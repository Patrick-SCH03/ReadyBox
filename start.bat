@echo off
chcp 65001 >nul
rem 레디박스 시연 화면 열기: 로컬 서버가 뜨면 브라우저가 열림 (Node.js 20 이상 필요, 끄려면 이 창을 닫음)
cd /d %~dp0
node tools\serve.mjs 8090 --open
