/* 把文件用云端给的 S3 表单传上去。桶没有开跨域，用 no-cors 发，看不到它的回应：传没传上，以云端接着查到的为准 */
export const postUpload = ({ url, fields }, file) => {
  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => form.append(key, value));
  form.append('file', file);
  return fetch(url, { method: 'POST', mode: 'no-cors', body: form });
};
