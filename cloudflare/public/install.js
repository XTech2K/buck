// The link on the landing page that installs the game as an app, or says how to where the browser
// doesn't let a page do that. There is no service worker, so the app always needs a connection.

const link = document.getElementById('open-install');
const popup = document.getElementById('install');
const installNow = document.getElementById('install-now');
let prompt = null; // The browser's offer to install, once it has made one

function setPrompt(event) {
  prompt = event;
  installNow.hidden = !prompt;
}

/** The kind of device this is, matching data-device in the page, or null if none of them fit. */
function device() {
  const {userAgent, maxTouchPoints} = navigator;
  if (/Android/.test(userAgent)) return 'android';
  // iPads say that they're Macs, but Macs don't have touch screens
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'ios';
  if (/Macintosh/.test(userAgent)) return 'mac';
  return /Windows|Linux|CrOS/.test(userAgent) ? 'computer' : null;
}

async function install() {
  const offer = prompt;
  // Each offer can only be used once
  setPrompt(null);
  popup.close();
  await offer.prompt();
}

// Chrome and similar browsers send this when the game can be installed and isn't already. Chrome waits
// until someone has spent about 30 seconds here, so it can also come while the pop-up is open
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  setPrompt(event);
});

window.addEventListener('appinstalled', () => {
  setPrompt(null);
  popup.close();
  link.hidden = true;
});

link.addEventListener('click', () => prompt ? install() : popup.showModal());
installNow.addEventListener('click', install);

const here = device();
if (here) for (const steps of popup.querySelectorAll('[data-device]')) steps.hidden = steps.dataset.device !== here;

// Safari on iPhones and iPads has its own way of saying that this is the installed app
link.hidden = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
