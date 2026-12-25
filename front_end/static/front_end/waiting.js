'use strict';

// Reloads the waiting room when someone sits, leaves or starts the game.

const room = document.getElementById('waiting');
const before = JSON.stringify(JSON.parse(document.getElementById('players').textContent));

async function check() {
  try {
    const response = await fetch(room.dataset.state);
    const result = response.status === 403 ? {started: true} : await response.json();
    const name = document.querySelector('input[name=name]:not([type=hidden])');
    const typing = name && name.value !== '';
    if (result.started || (!typing && JSON.stringify(result.players) !== before)) {
      window.location.assign(room.dataset.page);
      return;
    }
  } catch (error) {
    // Try again shortly
  }
  setTimeout(check, 2000);
}

setTimeout(check, 2000);
