// Convert the existing WebSocket callbacks without introducing another transport. The request layer always
// answers (a reply, or a local failure when it cannot be sent or times out), so no timer is kept here; a
// failure rejects with the reply's own code, reason code and message.
export function cloudCallback(send) {
  return new Promise((resolve, reject) => {
    send((response) => {
      if (response?.success) resolve(response.data);
      else
        reject(
          Object.assign(new Error(response?.message || ''), {
            code: response?.code,
            reason: response?.reason,
            local: response?.local,
          })
        );
    });
  });
}
