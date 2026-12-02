// F-26 Consola para Windows (Electron): misma pantalla que la APK
const { app, BrowserWindow, session } = require('electron');
process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';
const path = require('path');

function crear() {
  const win = new BrowserWindow({
    width: 1320, height: 880, minWidth: 420, minHeight: 600,
    title: 'F-26 Consola', backgroundColor: '#0d0f12', autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: false,   // contenido local y de confianza: el puente vive en la misma página
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false, // que no se frene el keep-alive ni el audio si la ventana queda atrás
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'www', 'index.html'));
}

app.whenReady().then(() => {
  // micrófono (UMC) permitido para nuestra propia página
  session.defaultSession.setPermissionRequestHandler((wc, permiso, cb) => cb(permiso === 'media'));
  session.defaultSession.setPermissionCheckHandler((wc, permiso) => permiso === 'media');
  crear();
});
app.on('window-all-closed', () => app.quit());
