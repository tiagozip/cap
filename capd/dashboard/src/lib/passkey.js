const bytes = (value) =>
  Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );

const text = (buffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export const passkeysWork = () =>
  !!window.isSecureContext && !!window.PublicKeyCredential;

export const passkeyError = (e) =>
  ({
    NotAllowedError: "You closed the passkey prompt, or it timed out.",
    InvalidStateError: "This device already has a passkey here.",
    SecurityError: "Passkeys only work on this dashboard's own address.",
  })[e?.name] ?? "Your browser couldn't use a passkey.";

export async function createPasskey(options) {
  const { id, response } = await navigator.credentials.create({
    publicKey: {
      ...options,
      challenge: bytes(options.challenge),
      user: { ...options.user, id: bytes(options.user.id) },
      excludeCredentials: options.excludeCredentials.map((c) => ({
        ...c,
        id: bytes(c.id),
      })),
    },
  });
  return {
    id,
    response: {
      clientDataJSON: text(response.clientDataJSON),
      authenticatorData: text(response.getAuthenticatorData()),
      publicKey: text(response.getPublicKey()),
      publicKeyAlgorithm: response.getPublicKeyAlgorithm(),
    },
  };
}

export async function usePasskey(options) {
  const { id, response } = await navigator.credentials.get({
    publicKey: { ...options, challenge: bytes(options.challenge) },
  });
  return {
    id,
    response: {
      clientDataJSON: text(response.clientDataJSON),
      authenticatorData: text(response.authenticatorData),
      signature: text(response.signature),
    },
  };
}
