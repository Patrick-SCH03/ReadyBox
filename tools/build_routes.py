"""배송 경로 데이터 만들기: 인하대 용현캠퍼스 둘레 실제 도로망·건물(OpenStreetMap)로 기사별 정류장과 순서를 계산.

1) Overpass 로 영역 안 차도·건물 중심·회전 제한(좌회전 금지 등)을 받음 (임시 폴더에 저장해 두고 다시 씀)
2) 이동 비용은 시간(초): 도로 종류별 속도로 달린 시간 + 교차로 회전 비용(우회전·좌회전·유턴), 일방통행과 회전 제한은 못 지나감.
   회전을 따지려고 '도로 구간'을 점으로 하는 그래프(앞 구간 → 다음 구간 = 회전)를 만들어 데이크스트라로 건물 사이 시간표를 구함
3) 처음 배정(기존): 건물을 넓은 쪽 축으로 반씩 거듭 잘라 120 권역, 기사마다 권역 건물을 무작위로 1·2회전에 나눔
4) 기사 간 재배정(VRP): 회전(기사 × 1·2회전)마다 정류장 수·상자 수는 그대로 두고, 가까운 정류장끼리 맞바꿔
   전체 이동 시간이 줄면 받아들임 (어림값으로 거른 뒤 두 경로를 정확히 다시 풀어 확인)
5) 회전마다 순서: 정류장 12곳 이하는 동적계획(Held-Karp)으로 가장 짧은 시간 순서를 정확히, 그보다 많으면 2-opt,
   순서대로 상자 수가 고르게 구역 5개
6) ops/routes_data.js 로 씀 (window.ROUTE_DATA). 거리는 고른 시간 최단 길을 따라 잰 값. 화면의 경로 선은 카카오 길찾기가 따로 그림

사용: python tools/build_routes.py   (numpy, scipy 필요)
도로·건물·회전 제한 데이터 © OpenStreetMap contributors (ODbL)
"""
import json
import math
import os
import sys
import tempfile
import time
import urllib.parse
import urllib.request

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S, W, N, E = 37.437, 126.636, 37.462, 126.686          # 인하대 용현캠퍼스 둘레 용현·주안·학익동, 약 4.4 × 2.8 km
TERM = (37.4410, 126.6440)                             # 가상 터미널 자리 (용현·학익 1블록 쪽)
PER_STOP = 1.35                                        # 정류장 하나에 평균 상자 수
NZ = 5
LAT0 = (S + N) / 2
MX = 111320 * math.cos(math.radians(LAT0))             # 경도 1도 = m
MY = 110540                                            # 위도 1도 = m
CACHE = os.path.join(tempfile.gettempdir(), f'readybox_osm_{S}_{W}_{N}_{E}.json')
CACHE_R = os.path.join(tempfile.gettempdir(), f'readybox_osm_restr_{S}_{W}_{N}_{E}.json')
ROADS = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link'
SKIP_BUILDING = {'garage', 'garages', 'shed', 'roof', 'construction', 'ruins', 'hut', 'carport', 'transformer_tower', 'container', 'bunker', 'tank'}
# 도로 종류별 도심 배송 차량 평균 속도 (km/h, 신호·정차 포함 어림)
SPEED = {'motorway': 60, 'motorway_link': 35, 'trunk': 45, 'trunk_link': 30, 'primary': 35, 'primary_link': 25,
         'secondary': 30, 'secondary_link': 22, 'tertiary': 25, 'tertiary_link': 20, 'unclassified': 20,
         'residential': 15, 'living_street': 8}
# 비용 모델 매개변수: 카카오 길찾기 표본 24회전(212구간)의 같은 정류장 순서에 맞춰 격자 탐색으로 고름 (절반으로 맞추고 절반으로 확인).
# 유턴을 막다른 길에서만 허용하는 것이 가장 크게 맞았고, 주택가·생활도로 속도 배율은 거의 영향 없음.
# scale 은 같은 길에서 카카오가 잡는 시간에 맞춘 시간 배율
PARAMS = {'res': 1.0, 'liv': 1.0, 'right': 4, 'left': 40, 'u': 40, 'uturn': 'deadend', 'snap': 'node', 'scale': 1.25}
OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://lz4.overpass-api.de/api/interpreter']


def fetch(q, path):
    if os.path.exists(path):
        return json.load(open(path, encoding='utf-8'))
    err = None
    for url in OVERPASS:
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({'data': q}).encode(), headers={'User-Agent': 'readybox-sim/1.0'})
            with urllib.request.urlopen(req, timeout=300) as r:
                data = json.loads(r.read().decode('utf-8'))
            json.dump(data, open(path, 'w', encoding='utf-8'))
            return data
        except Exception as e:   # 서버가 바쁘면 다음 주소로
            err = e
    raise err


def overpass():
    return fetch(f"""[out:json][timeout:180];
(way["highway"~"^({ROADS})$"]({S},{W},{N},{E}););
out body; >; out skel qt;
way["building"]({S},{W},{N},{E}); out tags center qt;""", CACHE)


def restrictions():
    return fetch(f'[out:json][timeout:120];relation["type"="restriction"]({S},{W},{N},{E});out body;', CACHE_R)


def split(idx, x, y, k, out):
    # 건물 수가 k 에 비례하게 넓은 쪽 축으로 잘라 나감 (권역이 고르고 모여 있게)
    if k == 1:
        out.append(idx)
        return
    k1 = k // 2
    ax = x if np.ptp(x[idx]) >= np.ptp(y[idx]) else y
    idx = idx[np.argsort(ax[idx], kind='stable')]
    cut = round(len(idx) * k1 / k)
    split(idx[:cut], x, y, k1, out)
    split(idx[cut:], x, y, k - k1, out)


def one_way(tags):
    # 1: 그은 방향만, -1: 반대 방향만, 0: 양방향 (회전교차로·고속도로는 일방통행)
    ow = str(tags.get('oneway', '')).lower()
    if ow in ('yes', 'true', '1') or tags.get('junction') in ('roundabout', 'circular') or (tags.get('highway') == 'motorway' and ow != 'no'):
        return 1
    if ow == '-1':
        return -1
    return 0


def held_karp(Dm):
    # 터미널(0)에서 떠나 정류장 1..m 을 모두 들르고 돌아오는 가장 짧은 순서 (방향 비용표, 정확한 답)
    m = Dm.shape[0] - 1
    full = (1 << m) - 1
    INF = np.inf
    dp = np.full((full + 1, m), INF)
    par = np.full((full + 1, m), -1, dtype=np.int32)
    for j in range(m):
        dp[1 << j, j] = Dm[0, j + 1]
    C = Dm[1:, 1:]
    bits = np.array([1 << k for k in range(m)])
    for mask in range(1, full):
        row = dp[mask]
        js = np.nonzero(np.isfinite(row))[0]
        if not len(js):
            continue
        ks = np.nonzero((mask & bits) == 0)[0]
        cand = row[js][:, None] + C[np.ix_(js, ks)]
        bi = cand.argmin(0)
        val = cand[bi, np.arange(len(ks))]
        nm = mask | bits[ks]
        upd = val < dp[nm, ks]
        dp[nm[upd], ks[upd]] = val[upd]
        par[nm[upd], ks[upd]] = js[bi[upd]]
    tot = dp[full] + Dm[1:, 0]
    j = int(tot.argmin())
    order, mask = [], full
    while j >= 0:
        order.append(j)
        pj = int(par[mask, j])
        mask ^= 1 << j
        j = pj
    return [k + 1 for k in order[::-1]]


def two_opt_dir(Dm, tour):
    # 방향 비용표용 2-opt: 뒤집은 구간 안쪽 방향도 바뀌므로 길이를 통째로 다시 잼
    L = lambda t: float(sum(Dm[t[i], t[i + 1]] for i in range(len(t) - 1)))
    best, bl = list(tour), L(tour)
    improved = True
    while improved:
        improved = False
        for i in range(1, len(best) - 2):
            for j in range(i + 1, len(best) - 1):
                cand = best[:i] + best[i:j + 1][::-1] + best[j + 1:]
                cl = L(cand)
                if cl < bl - 1e-6:
                    best, bl, improved = cand, cl, True
    return best


def xy(lat, lng):
    return (np.asarray(lng) - W) * MX, (N - np.asarray(lat)) * MY      # x 동쪽, y 남쪽 (m)


def load_network():
    """OSM 을 읽어 공공 도로(가장 큰 강한 연결 덩어리)·방향 구간·회전 제한·건물을 한 번 정리해 둠"""
    osm = overpass()
    nodes, ways, blds = {}, [], []
    for el in osm['elements']:
        if el['type'] == 'node':
            nodes[el['id']] = (el['lat'], el['lon'])
        elif el['type'] == 'way' and 'highway' in el.get('tags', {}):
            # 단지 안길·주차장 통로는 빼고 공공 도로만 (내비 길찾기와 맞춤)
            if el['tags']['highway'] == 'service':
                continue
            ways.append((el['id'], el['nodes'], one_way(el['tags']), el['tags']['highway']))
        elif el['type'] == 'way' and 'center' in el and el.get('tags', {}).get('building') not in SKIP_BUILDING:
            blds.append((el['center']['lat'], el['center']['lon']))
    ids = list(nodes)
    ix = {k: i for i, k in enumerate(ids)}
    lat = np.array([nodes[k][0] for k in ids]); lng = np.array([nodes[k][1] for k in ids])
    px, py = xy(lat, lng)
    seg = []   # (from, to, way, 도로 종류)
    for wid, w, ow, hw in ways:
        for u, v in zip(w, w[1:]):
            if u in ix and v in ix and u != v:
                if ow >= 0:
                    seg.append((ix[u], ix[v], wid, hw))
                if ow <= 0:
                    seg.append((ix[v], ix[u], wid, hw))
    sa = np.array([s[0] for s in seg]); sb = np.array([s[1] for s in seg])
    G0 = coo_matrix((np.ones(len(seg)), (sa, sb)), shape=(len(ids),) * 2).tocsr()
    _, lab = connected_components(G0, directed=True, connection='strong')
    keep = np.where(lab == np.bincount(lab).argmax())[0]
    inkeep = np.zeros(len(ids), bool); inkeep[keep] = True
    seg = [s for s in seg if inkeep[s[0]] and inkeep[s[1]]]
    # 회전 제한: (들어온 도로, 교차로 점, 나가는 도로) 금지 / 들어온 도로에서는 그 도로로만 / 그 점에서 유턴 금지
    ban, only, no_u, n_r = set(), {}, set(), 0
    for r in restrictions()['elements']:
        kind = r.get('tags', {}).get('restriction', '')
        fr = [m['ref'] for m in r['members'] if m['role'] == 'from' and m['type'] == 'way']
        to = [m['ref'] for m in r['members'] if m['role'] == 'to' and m['type'] == 'way']
        via = [ix[m['ref']] for m in r['members'] if m['role'] == 'via' and m['type'] == 'node' and m['ref'] in ix]
        if not via:
            continue
        n_r += 1
        if kind == 'no_u_turn' and not (fr and to):
            no_u.add(via[0])
        elif kind.startswith('no_') and fr and to:
            ban.add((fr[0], via[0], to[0]))
        elif kind.startswith('only_') and fr and to:
            only[(fr[0], via[0])] = to[0]
    # 건물: 공공 도로에서 150 m 넘게 떨어진 건물은 뺌
    tree = cKDTree(np.c_[px[keep], py[keep]])
    bl = np.array(blds)
    dd, _ = tree.query(np.c_[xy(bl[:, 0], bl[:, 1])])
    bl = bl[dd < 150]
    print(f'OSM: 도로 {len(ways)}개, 공공 도로 점 {len(keep)}개, 방향 구간 {len(seg)}개, 일방통행 도로 {sum(1 for w in ways if w[2])}개, '
          f'회전 제한 {n_r}건, 건물 {len(bl)}개')
    return {'px': px, 'py': py, 'keep': keep, 'tree': tree, 'seg': seg, 'ban': ban, 'only': only, 'no_u': no_u, 'n_r': n_r, 'bl': bl}


def cost_graph(net, pts, P):
    """점들(위도·경도) 사이 이동 시간표와 고른 길의 거리를 구함.
    구간 그래프: 점 = 방향 도로 구간, 선 = 앞 구간에서 다음 구간으로 넘어가기(회전 비용 + 다음 구간 달린 시간).
    P: res·liv(주택가·생활도로 속도 배율), right·left·u(회전 비용 초), uturn('any' 어디서나 · 'deadend' 막다른 길만),
       snap('node' 가장 가까운 도로 점 · 'seg' 가장 가까운 도로 구간 위 한 점), scale(시간표 전체 배율)"""
    px, py, seg = net['px'], net['py'], net['seg']
    M = len(seg)
    eu = np.array([s[0] for s in seg]); ev = np.array([s[1] for s in seg]); ew = np.array([s[2] for s in seg])
    elen = np.hypot(px[ev] - px[eu], py[ev] - py[eu])
    sp = np.array([SPEED.get(s[3], 15) * (P['res'] if s[3] == 'residential' else P['liv'] if s[3] == 'living_street' else 1.0) for s in seg])
    etime = elen / (sp / 3.6)
    brg = np.degrees(np.arctan2(-(py[ev] - py[eu]), px[ev] - px[eu]))      # 북쪽이 + 인 각도
    out_of, in_of = {}, {}
    for e in range(M):
        out_of.setdefault(int(eu[e]), []).append(e)
        in_of.setdefault(int(ev[e]), []).append(e)
    ban, only, no_u = net['ban'], net['only'], net['no_u']
    W_ = {}                       # (앞, 뒤) → 비용 (같은 쌍은 작은 값)
    def add(a, b, w):
        if w < W_.get((a, b), np.inf):
            W_[(a, b)] = w
    into = [[] for _ in range(M)]   # 구간으로 들어오는 (앞 구간, 회전 비용)
    for e1 in range(M):
        v = int(ev[e1])
        for e2 in out_of.get(v, []):
            if (ew[e1], v, ew[e2]) in ban or ((ew[e1], v) in only and only[(ew[e1], v)] != ew[e2]):
                continue
            d = (brg[e2] - brg[e1] + 540) % 360 - 180
            if ev[e2] == eu[e1] or abs(d) > 150:
                dead = len(out_of.get(v, [])) == 1           # 되돌아가는 길밖에 없는 막다른 길
                if (v in no_u or P['uturn'] == 'deadend') and not dead:
                    continue
                pen = P['u']
            elif d > 35:
                pen = P['left']
            elif d < -35:
                pen = P['right']
            else:
                pen = 0.0
            into[e2].append((e1, pen))
            add(e1, e2, etime[e2] + pen)
    K = len(pts)
    dep0, arr0 = M, M + K
    first, last, direct = {}, {}, {}     # 거리 계산용: 처음 구간에서 달린 몫, 마지막 구간 (구간, 몫), 같은 구간 안 바로 가기
    qx, qy = xy(pts[:, 0], pts[:, 1])
    if P['snap'] == 'node':
        _, ni = net['tree'].query(np.c_[qx, qy])
        for i in range(K):
            n = int(net['keep'][ni[i]])
            for e in out_of.get(n, []):
                add(dep0 + i, e, etime[e]); first[(dep0 + i, e)] = 1.0
            for e in in_of.get(n, []):
                add(e, arr0 + i, 0.0); last[(e, arr0 + i)] = (e, 0.0)
    else:
        # 방향 구간을 양방향 도로 조각으로 묶음: 조각 = (작은 점, 큰 점, 도로) → [작은→큰 구간, 큰→작은 구간]
        pieces = {}
        for e in range(M):
            a, b = int(min(eu[e], ev[e])), int(max(eu[e], ev[e]))
            p = pieces.setdefault((a, b, ew[e]), [-1, -1])
            p[0 if eu[e] == a else 1] = e
        keys = list(pieces)
        pa = np.array([k[0] for k in keys]); pb = np.array([k[1] for k in keys])
        mtree = cKDTree(np.c_[(px[pa] + px[pb]) / 2, (py[pa] + py[pb]) / 2])
        _, cand = mtree.query(np.c_[qx, qy], k=16)
        on = {}
        for i in range(K):
            best = None
            for c in cand[i]:
                ax, ay, bx_, by_ = px[pa[c]], py[pa[c]], px[pb[c]], py[pb[c]]
                vx, vy = bx_ - ax, by_ - ay
                f = float(np.clip(((qx[i] - ax) * vx + (qy[i] - ay) * vy) / (vx * vx + vy * vy + 1e-9), 0, 1))
                dist = math.hypot(ax + f * vx - qx[i], ay + f * vy - qy[i])
                if best is None or dist < best[0]:
                    best = (dist, c, f)
            _, c, f = best
            e_ab, e_ba = pieces[keys[c]]
            on.setdefault(c, []).append((i, f))
            if e_ab >= 0:
                add(dep0 + i, e_ab, (1 - f) * etime[e_ab]); first[(dep0 + i, e_ab)] = 1 - f
                for x, pen in into[e_ab]:
                    add(x, arr0 + i, pen + f * etime[e_ab]); last[(x, arr0 + i)] = (e_ab, f)
            if e_ba >= 0:
                add(dep0 + i, e_ba, f * etime[e_ba]); first[(dep0 + i, e_ba)] = f
                for x, pen in into[e_ba]:
                    add(x, arr0 + i, pen + (1 - f) * etime[e_ba]); last[(x, arr0 + i)] = (e_ba, 1 - f)
        for c, lst in on.items():          # 같은 조각 위 두 점: 진행 방향이 맞으면 바로 감
            e_ab, e_ba = pieces[keys[c]]
            for i, fi in lst:
                for j, fj in lst:
                    if i != j and e_ab >= 0 and fj > fi:
                        add(dep0 + i, arr0 + j, (fj - fi) * etime[e_ab]); direct[(i, j)] = (fj - fi) * elen[e_ab]
                    if i != j and e_ba >= 0 and fj < fi:
                        add(dep0 + i, arr0 + j, (fi - fj) * etime[e_ba]); direct[(i, j)] = (fi - fj) * elen[e_ba]
    ab = np.array(list(W_.keys())); w = np.array(list(W_.values()))
    GT = coo_matrix((w + 1e-6, (ab[:, 0], ab[:, 1])), shape=(M + 2 * K,) * 2).tocsr()
    T = np.empty((K, K))
    for c0 in range(0, K, 200):
        idx = np.arange(c0, min(K, c0 + 200))
        T[idx] = dijkstra(GT, directed=True, indices=dep0 + idx)[:, arr0:arr0 + K]
    np.fill_diagonal(T, 0)
    preds = {}

    def dist(i, j):
        # 시간 최단 길을 되짚어 거리(m)를 셈: 처음·마지막 구간은 달린 몫만
        if i == j:
            return 0.0
        if i not in preds:
            preds[i] = dijkstra(GT, directed=True, indices=dep0 + i, return_predecessors=True)[1]
        pred, src = preds[i], dep0 + i
        x = pred[arr0 + j]
        if x == src:
            return float(direct[(i, j)])
        e2, f = last[(x, arr0 + j)]
        s = f * elen[e2]
        n = x
        while n != src and n >= 0:
            p = pred[n]
            s += (first[(src, n)] if p == src else 1.0) * elen[n]
            n = p
        return float(s)

    return {'T': T * P['scale'], 'dist': dist}


def main():
    t0 = time.time()
    D = json.loads(open(os.path.join(ROOT, 'viz', 'data.js'), encoding='utf-8').read().split('=', 1)[1].strip().rstrip(';'))
    rows = D['readybox']['17']['drivers']
    ND = D['params']['drivers']
    net = load_network()
    # 점 0 = 터미널, 점 1.. = 건물
    pts = np.r_[[TERM], net['bl']]
    C = cost_graph(net, pts, PARAMS)
    T = C['T']
    print(f'시간표: 점 {len(pts)}개 ({PARAMS["snap"]} 붙이기), {time.time() - t0:.0f}초')
    tk = 0
    reach = np.isfinite(T[0]) & np.isfinite(T[:, 0])
    bk = np.arange(1, len(pts))[reach[1:]]
    bl = pts[bk]
    bx, by = xy(bl[:, 0], bl[:, 1])
    leg_dists = lambda i, js: [C['dist'](i, j) for j in js]
    NB = len(bl)

    def tour_cost(stops):
        # 정류장(건물) 목록 → (순서 목록, 시간 초)
        ks = np.r_[tk, bk[stops]]
        Dm = T[np.ix_(ks, ks)]
        m = len(stops)
        t = [0] + held_karp(Dm) + [0] if m <= 12 else two_opt_dir(Dm, nn_tour(Dm))
        return [stops[i - 1] for i in t[1:-1]], float(sum(Dm[t[i], t[i + 1]] for i in range(len(t) - 1)))

    def nn_tour(Dm):
        left = list(range(1, Dm.shape[0])); cur = 0; nn = []
        while left:
            j = min(left, key=lambda k: Dm[cur, k]); nn.append(j); left.remove(j); cur = j
        return [0] + nn + [0]

    # ---- 처음 배정(기존): 건물 덩어리 120 권역, 권역 건물을 무작위로 1·2회전에 나눔
    groups = []
    split(np.arange(NB), bx, by, ND, groups)
    labels = np.empty(NB, int)
    for g, idx in enumerate(groups):
        labels[idx] = g
    rng = np.random.default_rng(91)
    cl_of = rng.permutation(ND)
    R = []   # 회전 = 기사 × 1·2회전: 정류장(건물 번호) 목록, 상자 수
    for d in range(ND):
        members = np.where(labels == cl_of[d])[0]
        perm = np.random.default_rng(1000 + d).permutation(members)
        B = len(perm)
        m0 = max(3, min(round(rows['n1'][d] / PER_STOP), int(B * 0.4)))
        picks = [perm[:m0], perm[m0:] if B - m0 >= 3 else perm]
        for tr in (0, 1):
            n = rows['n1'][d] if tr == 0 else rows['n2'][d]
            R.append({'d': d, 'tr': tr, 'n': n, 'stops': [int(b) for b in picks[tr][:max(3, round(n / PER_STOP))]]})
    owner = np.full(NB, -1)
    for r, x in enumerate(R):
        for b in x['stops']:
            owner[b] = r
    for x in R:
        x['order'], x['sec'] = tour_cost(x['stops'])
    sec_fixed = sum(x['sec'] for x in R)
    fixed_snapshot = [(list(x['order'])) for x in R]
    print(f'기존 배정: 정류장 {sum(len(x["stops"]) for x in R)}곳, 이동 {sec_fixed / 3600:.1f}시간, {time.time() - t0:.0f}초')

    # ---- 기사 간 재배정: 가까운 정류장끼리 맞바꾸기 (정류장 수 · 상자 수는 회전마다 그대로)
    Tsym = (T + T.T) / 2
    nb_of = []
    tb_tree = cKDTree(np.c_[bx, by])
    _, cand = tb_tree.query(np.c_[bx, by], k=40)      # 직선으로 가까운 40곳 중 시간으로 가까운 20곳
    for b in range(NB):
        c = [int(x) for x in cand[b] if x != b]
        c.sort(key=lambda o: Tsym[bk[b], bk[o]])
        nb_of.append(c[:20])

    def seq_of(r):
        return [tk] + [int(bk[b]) for b in R[r]['order']] + [tk]

    def est_swap(r, a, b):
        # 회전 r 에서 a 를 빼고 b 를 넣었을 때 시간 변화 어림 (지금 순서 기준, 가장 싼 자리에 끼움)
        s = seq_of(r)
        i = R[r]['order'].index(a) + 1
        gain = T[s[i - 1], s[i]] + T[s[i], s[i + 1]] - T[s[i - 1], s[i + 1]]
        s2 = s[:i] + s[i + 1:]
        kb = int(bk[b])
        ins = min(T[s2[j], kb] + T[kb, s2[j + 1]] - T[s2[j], s2[j + 1]] for j in range(len(s2) - 1))
        return ins - gain

    tried = accepted = 0
    for it in range(10):
        moved = 0
        order_r = np.random.default_rng(7 + it).permutation(len(R))
        for r in order_r:
            for a in list(R[r]['stops']):
                if owner[a] != r:
                    continue
                best = None
                for b in nb_of[a]:
                    s = owner[b]
                    if s == r or s < 0:   # 배송할 건물 묶음은 그대로: 아무도 안 가는 건물과는 맞바꾸지 않음
                        continue
                    e = est_swap(r, a, b) + (est_swap(s, b, a) if s >= 0 else 0.0)
                    if e < -1.0 and (best is None or e < best[0]):
                        best = (e, b)
                if not best:
                    continue
                b = best[1]; s = owner[b]
                tried += 1
                ra = [x for x in R[r]['stops'] if x != a] + [b]
                oa, ca = tour_cost(ra)
                old = R[r]['sec'] + (R[s]['sec'] if s >= 0 else 0.0)
                if s >= 0:
                    rb = [x for x in R[s]['stops'] if x != b] + [a]
                    ob, cb = tour_cost(rb)
                else:
                    cb = 0.0
                if ca + cb < old - 0.5:
                    R[r].update(stops=ra, order=oa, sec=ca); owner[a] = s; owner[b] = r
                    if s >= 0:
                        R[s].update(stops=rb, order=ob, sec=cb)
                    accepted += 1; moved += 1
        tot_now = sum(x['sec'] for x in R)
        print(f'  재배정 {it + 1}회차: 맞바꿈 {moved}건, 이동 {tot_now / 3600:.1f}시간 ({100 * (1 - tot_now / sec_fixed):.1f}% 줄어듦), {time.time() - t0:.0f}초')
        if moved == 0:
            break
    sec_vrp = sum(x['sec'] for x in R)
    haul = sum(float(T[tk, bk[x['order'][0]]] + T[bk[x['order'][-1]], tk]) for x in R)
    print(f'터미널 오가는 첫·마지막 구간 {haul / 3600:.1f}시간 = 전체의 {100 * haul / sec_vrp:.0f}%')

    # ---- 거리(시간 최단 길을 따라)와 내보내기
    def route_out(stops, order, n):
        ks = [tk] + [int(bk[b]) for b in order] + [tk]
        legs_s = [float(T[ks[i], ks[i + 1]]) for i in range(len(ks) - 1)]
        legs_m = [leg_dists(ks[i], [ks[i + 1]])[0] for i in range(len(ks) - 1)]
        return legs_s, legs_m

    out_drivers = [[None, None] for _ in range(ND)]
    tot = tot_base = tot_fixed = 0.0
    for ri, x in enumerate(R):
        n, stops = x['n'], x['stops']
        m = len(stops)
        cnt = np.bincount(np.arange(n) % m, minlength=m)
        pos = {b: k for k, b in enumerate(stops)}
        legs_s, legs_m = route_out(stops, x['order'], n)
        # 기사가 늘 하던 순서(터미널에서 가까운 곳부터) 어림: 같은 정류장의 최근접 순서 거리
        ks = np.r_[tk, bk[stops]]
        nt = nn_tour(T[np.ix_(ks, ks)])
        nn_ks = [int(ks[i]) for i in nt]
        base = sum(leg_dists(nn_ks[i], [nn_ks[i + 1]])[0] for i in range(len(nn_ks) - 1))
        fo = fixed_snapshot[ri]
        fks = [tk] + [int(bk[b]) for b in fo] + [tk]
        tot_fixed += sum(leg_dists(fks[i], [fks[i + 1]])[0] for i in range(len(fks) - 1))
        cum, zone = 0, [0] * m
        order = [pos[b] for b in x['order']]
        for s in order:
            zone[s] = min(NZ - 1, (cum * NZ) // n); cum += int(cnt[s])
        out_drivers[x['d']][x['tr']] = {
            's': [[round(float(bl[b, 0]), 6), round(float(bl[b, 1]), 6), int(cnt[k])] for k, b in enumerate(stops)],
            'o': order, 'z': zone, 'l': [round(v) for v in legs_m], 'lt': [round(v) for v in legs_s],
            'base': round(base), 'len': round(sum(legs_m)), 'sec': round(sum(legs_s)),
        }
        tot += sum(legs_m); tot_base += base
    terr = []
    for d in range(ND):
        p = np.array([s[:2] for T_ in out_drivers[d] for s in T_['s']])
        terr.append([round(float(p[:, 0].min()), 6), round(float(p[:, 1].min()), 6), round(float(p[:, 0].max()), 6), round(float(p[:, 1].max()), 6)])
    data = {'bbox': [S, W, N, E], 'term': [TERM[0], TERM[1]], 'terr': terr, 'drivers': out_drivers,
            'total': round(tot), 'totalBase': round(tot_base), 'totalFixed': round(tot_fixed),
            'time': round(sec_vrp), 'timeFixed': round(sec_fixed), 'oneway': True, 'turns': True,
            'model': {'speed': SPEED, **PARAMS, 'restrictions': net['n_r']},
            'method': '시간 기준(도로 종류별 속도 · 회전 비용 · 회전 제한) · 기사 간 재배정 · 동적계획',
            'src': 'OpenStreetMap contributors (ODbL)'}
    path = os.path.join(ROOT, 'ops', 'routes_data.js')
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write('// 배송 경로 데이터: tools/build_routes.py 가 만듦 (도로·건물·회전 제한 © OpenStreetMap contributors, ODbL https://opendatacommons.org/licenses/odbl/)\n')
        f.write('window.ROUTE_DATA = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print(f'재배정: 맞바꿈 시도 {tried}건 · 받아들임 {accepted}건')
    print(f'끝: 이동 시간 {sec_fixed / 3600:.1f} → {sec_vrp / 3600:.1f}시간 ({100 * (1 - sec_vrp / sec_fixed):.1f}% 줄어듦), '
          f'거리 {tot_fixed / 1000:.0f} → {tot / 1000:.0f} km ({100 * (1 - tot / tot_fixed):.1f}%), 최근접 순서 {tot_base / 1000:.0f} km, '
          f'{os.path.getsize(path) / 1e6:.2f} MB, {time.time() - t0:.0f}초')


if __name__ == '__main__':
    sys.exit(main())
