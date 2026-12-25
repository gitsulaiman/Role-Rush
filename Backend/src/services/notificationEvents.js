const { EventEmitter } = require('events');

const emitter = new EventEmitter();
emitter.setMaxListeners(0);

function emitNotification(userId, notification) {
  if (!userId || !notification) return;
  emitter.emit(`user:${String(userId)}`, notification);
}

function subscribeUserNotifications(userId, listener) {
  const channel = `user:${String(userId)}`;
  emitter.on(channel, listener);
  return () => emitter.off(channel, listener);
}

module.exports = { emitNotification, subscribeUserNotifications };
