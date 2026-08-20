/**
 * Build a hosts.yml in the layout gh itself writes.
 *
 * Used when we have a token but no usable file to copy — either the user
 * supplied a token directly, or gh stores its credentials in the OS keyring
 * and its own hosts.yml therefore contains no token.
 */
export function buildHostsYml(host, login, token) {
  const user = login || 'x-access-token';
  return [
    `${host}:`,
    `    users:`,
    `        ${user}:`,
    `            oauth_token: ${token}`,
    `    oauth_token: ${token}`,
    `    user: ${user}`,
    `    git_protocol: https`,
    '',
  ].join('\n');
}
