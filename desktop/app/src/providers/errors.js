
'use strict';
function mapError(status, body) {
  const error = body && (body.error || body) || {};
  // 仅用于分类；绝不把上游原文（可能含敏感字段）回传、记录或持久化。
  const code = String([error.code, error.type, error.status].filter(Boolean).join(' ')).toLowerCase();
  const text = String(error.message || '').toLowerCase();
  let result;
  if (status === 401 || /invalid.*key|key.*(invalid|not valid)|authentication|api_key_invalid/.test(code + text)) result = ['invalid_key', 'API Key 无效或已失效，请在接入设置中更换。'];
  else if (status === 402 || /quota|balance|credit|billing|resource_exhausted|insufficient/.test(code + text)) result = ['quota', '余额或可用额度不足，请到服务商账户查看并补充。'];
  else if (status === 429 || /rate_limit|too_many_requests/.test(code + text)) result = ['rate_limit', '请求过于频繁，请稍后重试；如持续出现，请检查服务商额度。'];
  else if (status === 403 || status === 404 || /model.*(not|unavailable|unsupported)|unsupported.*model|invalid.*model|not_found|permission/.test(code + text)) result = ['model_unavailable', '当前模型不可用或未获授权，请刷新模型清单后换一个。'];
  else if (status >= 500) result = ['unavailable', '模型服务暂时不可用，请稍后重试。'];
  else if (status) result = ['request', '服务商未接受这次请求，请检查所选模型后重试。'];
  else result = ['network', '网络连接失败，请检查网络后重试。'];
  return Object.assign(new Error(result[1]), { code: result[0], status: status || 0 });
}
module.exports = { mapError };
