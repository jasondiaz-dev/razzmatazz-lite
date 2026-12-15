# usage: sheet.sh prefix every cols rows
FF="$(ls -d /c/Users/jason/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg*/ffmpeg-*/bin | head -1)"
"$FF/ffmpeg" -v error -y -framerate 30 -i "$1-%04d.png" -vf "select='not(mod(n\,$2))',scale=320:-1,drawtext=fontfile=C\\\\:/Windows/Fonts/arial.ttf:text='%{expr\:n*$2}':x=4:y=4:fontsize=18:fontcolor=yellow:box=1,tile=$3x$4" -frames:v 1 "../sheet-$1.png"
