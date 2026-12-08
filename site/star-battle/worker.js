/* Star Battle generation worker. Keeps the board responsive on phones. */
importScripts("./core.js", "./deduction.js");

self.onmessage = function (event) {
  const message = event.data || {};
  const id = message.id;
  const options = message.options || {};
  try {
    const generator = self.StarBattleDeduction || self.StarBattleCore;
    const puzzle = generator.generatePuzzle(
      Object.assign({}, options, {
        onProgress: function (progress) {
          self.postMessage({ id: id, progress: progress });
        },
      })
    );
    self.postMessage({ id: id, puzzle: puzzle });
  } catch (err) {
    self.postMessage({ id: id, error: String((err && err.message) || err) });
  }
};
