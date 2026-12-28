// The pop-up for inviting players, with a message that has both the link and the code. On iPhones, links
// open in the browser even for someone who has installed the app, so they need the code to join from there.

const popup = document.getElementById('invite');
const message = document.getElementById('invite-text');
const sendButton = document.getElementById('invite-send');
const copyButton = document.getElementById('invite-copy');
const email = document.getElementById('invite-email');
const status = document.getElementById('invite-status');

export function setUpInvite(code) {
  const text = `Join my game of Buck!\n${location.origin}/?game=${encodeURIComponent(code)}\n\nOr open the Buck app and enter ${code}.`;
  message.textContent = text;
  // Email needs these line endings
  email.href = `mailto:?subject=${encodeURIComponent('Join my game of Buck')}&body=${encodeURIComponent(text.replaceAll('\n', '\r\n'))}`;

  // Phones and tablets have a menu for sending things with any app. Some computers have one too, but it's less familiar
  const canSend = Boolean(navigator.share) && matchMedia('(pointer: coarse)').matches;
  sendButton.hidden = !canSend;
  email.hidden = canSend;
  copyButton.classList.toggle('second', canSend);

  document.getElementById('open-invite').addEventListener('click', () => {
    showCopied(false);
    popup.showModal();
  });
  sendButton.addEventListener('click', () => send(text));
  copyButton.addEventListener('click', () => copy(text));
}

async function send(text) {
  try {
    // The link is only in the text, since some apps leave out one or the other when they're separate
    await navigator.share({text});
  } catch (error) {
    // Closing the menu without choosing anything isn't a problem
    if (error.name !== 'AbortError') status.textContent = "That didn't work. Try Copy invite instead.";
  }
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    showCopied(true);
  } catch {
    showCopied(false);
    getSelection().selectAllChildren(message);
    status.textContent = "The browser didn't allow that. The invite is selected, so you can copy it yourself.";
  }
}

function showCopied(copied) {
  copyButton.textContent = copied ? 'Copied!' : 'Copy invite';
  status.textContent = copied ? 'Now paste it into a text or an email.' : '';
}
