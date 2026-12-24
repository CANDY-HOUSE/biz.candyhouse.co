export const AUTH = 'https://auth.candyhouse.co';

// wait：等多久算失敗。背景同步不讓使用者等；使用者正在等的那一步給到伺服器自己的時限
export async function post(path, body, wait = 3000) {
  const response = await fetch(AUTH + path, {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    // 舊瀏覽器沒有這個方法：不設時限，照瀏覽器自己的
    signal: AbortSignal.timeout?.(wait),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
