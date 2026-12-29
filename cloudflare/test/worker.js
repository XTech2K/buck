// The real game, with a few extra controls that only the tests have.
import {GameRoom as RealRoom} from '../src/room.js';

export {default} from '../src/worker.js';

export class GameRoom extends RealRoom {
  /** Changes the score of a game that has started. Players see it after the next move. */
  setScores(scores) {
    const room = this.ctx.storage.kv.get('room');
    room.game.scores = scores;
    this.ctx.storage.kv.put('room', room);
  }

  /** Makes time pass whenever the clock is read, as if the server were slow. This lasts until the server closes. */
  slowDown(ms) {
    const realNow = Date.now.bind(Date);
    let extra = 0;
    Date.now = () => realNow() + (extra += ms);
  }
}
