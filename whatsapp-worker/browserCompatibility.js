// Puppeteer 25 makes executablePath asynchronous and replaces isConnected()
// with connected. Keep compatibility at our SDK boundary, never in node_modules.
const resolveBundledExecutable = async (puppeteer, exists) => {
  if (typeof puppeteer?.executablePath !== 'function') return null;
  const candidate = await puppeteer.executablePath();
  return typeof candidate === 'string' && candidate && exists(candidate) ? candidate : null;
};

const enableClientBrowserCompatibility = (client) => {
  const logout = client.logout;
  if (typeof logout !== 'function') return client;
  client.logout = function (...args) {
    const browser = this.pupBrowser;
    if (browser && typeof browser.isConnected !== 'function') {
      browser.isConnected = () => browser.connected === true;
    }
    return logout.apply(this, args);
  };
  return client;
};

module.exports = { resolveBundledExecutable, enableClientBrowserCompatibility };
