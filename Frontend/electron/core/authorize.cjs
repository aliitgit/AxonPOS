function trustedLocation(actual, expected) {
  try {
    const a = new URL(actual), e = new URL(expected);
    if (e.protocol === 'file:') {
      return a.protocol === 'file:' && a.host === e.host && a.pathname === e.pathname;
    }
    return ['http:', 'https:'].includes(e.protocol) && a.origin === e.origin;
  } catch { return false; }
}

function authorize(event, getMainWindow, trustedURL) {
  const win = getMainWindow();
  if (!win || win.isDestroyed() || event.sender !== win.webContents ||
      !event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
      !trustedLocation(event.senderFrame.url, trustedURL)) {
    throw new Error('Unauthorized request');
  }
  return win;
}

function secureContents(mainWindow, trustedURL, isDev, getBackendUrl, desktopToken) {
  const wc = mainWindow.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-attach-webview', event => event.preventDefault());
  for (const name of ['will-navigate', 'will-redirect']) wc.on(name, event => event.preventDefault());
  wc.session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  wc.session.setPermissionCheckHandler(() => false);
  if (!isDev) {
    wc.session.webRequest.onBeforeSendHeaders({ urls: ['http://127.0.0.1/*', 'http://localhost/*'] }, (details, done) => {
      const headers = details.requestHeaders;
      if (!wc.isDestroyed() && details.webContentsId === wc.id && details.frame === wc.mainFrame
          && wc.getURL().split('#')[0] === trustedURL && new URL(details.url).origin === getBackendUrl()) {
        headers['X-Axon-Client'] = desktopToken;
      } else return done({ cancel: true });
      done({ requestHeaders: headers });
    });
  }
}

module.exports = { authorize, secureContents };
