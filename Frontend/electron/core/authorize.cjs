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

module.exports = { authorize };
