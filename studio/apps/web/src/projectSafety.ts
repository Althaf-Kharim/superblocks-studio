export type ProjectWithSourceCode = {
  workspace: Record<string, unknown>;
  arduinoCode: string;
  pythonCode?: string;
  microPythonCode?: string;
  secretsRedacted?: boolean;
};

export function redactProjectSecrets<T extends ProjectWithSourceCode>(
  project: T
): T {
  const redact = (value: string | undefined): string | undefined =>
    value
      ?.replace(/(#define\s+BLYNK_AUTH_TOKEN\s+["'])[^"']+(["'])/gi, '$1REDACTED$2')
      .replace(/(\b(?:const\s+)?char\s*\*?\s*ssid\s*(?:\[\])?\s*=\s*["'])[^"']+(["'])/gi, '$1REDACTED$2')
      .replace(/(\b(?:const\s+)?char\s*\*?\s*(?:pass|password|wifi_password)\s*(?:\[\])?\s*=\s*["'])[^"']+(["'])/gi, '$1REDACTED$2')
      .replace(/(\b(?:ssid|pass|password|wifi_password)\s*=\s*["'])[^"']+(["'])/gi, '$1REDACTED$2')
      .replace(/(\bBLYNK_AUTH_TOKEN\s*=\s*["'])[^"']+(["'])/gi, '$1REDACTED$2');

  const encodedWorkspace = JSON.stringify(project.workspace)
    .replace(/(BLYNK_AUTH_TOKEN[^"']*["'])[^"']+(["'])/gi, '$1REDACTED$2')
    .replace(/((?:ssid|pass|password|wifi_password)[^"']*["'])[^"']+(["'])/gi, '$1REDACTED$2');

  return {
    ...project,
    workspace: JSON.parse(encodedWorkspace) as Record<string, unknown>,
    arduinoCode: redact(project.arduinoCode) ?? '',
    pythonCode: redact(project.pythonCode),
    microPythonCode: redact(project.microPythonCode),
    secretsRedacted: encodedWorkspace !== JSON.stringify(project.workspace) ||
      redact(project.arduinoCode) !== project.arduinoCode ||
      redact(project.pythonCode) !== project.pythonCode ||
      redact(project.microPythonCode) !== project.microPythonCode
  } as T;
}
