@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 星空シミュレータのローカルサーバーを起動しています...
echo ブラウザで http://localhost:5173/ を開きます。
echo 終了する場合はこのウィンドウを閉じてください。
start "" http://localhost:5173/
python -m http.server 5173
pause
