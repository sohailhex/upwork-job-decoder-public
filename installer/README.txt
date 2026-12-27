Windows installer
-----------------
On Windows:   npm install && npm run dist        (electron-builder + NSIS)
On Linux/CI (no Wine): 
  npx electron-builder --win --x64 --dir -c.win.signAndEditExecutable=false
  delete dist/win-unpacked/locales/* except en-US.pak (optional, saves 40 MB)
  makensis -DVERSION=1.1.0 -DAPPDIR=$PWD/dist/win-unpacked -DOUTFILE=$PWD/dist/UpworkJobDecoder-Setup-1.1.0.exe \
           -DICON=$PWD/build/icon.ico -DSIDEBAR=$PWD/installer/sidebar.bmp installer/installer.nsi
