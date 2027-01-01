import { IDENTIFY_HOST } from './identity';

/**
 * Hệ điều hành chỉ cho trình duyệt có giấy phép riêng của Apple mở bảng passkey, và Linux không có bảng đó. Chromium trong Electron vẫn
 * nhận yêu cầu rồi chờ mãi, nên trang đăng nhập đứng yên. Mã này trả lời ngay là không dùng được, để trang chuyển sang mật khẩu.
 * Khóa bảo mật cắm USB vẫn được chuyển cho Chromium. Trên Windows thì bảng passkey của máy chạy được nên không cần.
 *
 * Hàm được chuyển thành chữ rồi đưa vào trang, nên không được dùng bất cứ thứ gì khai báo bên ngoài nó.
 */
function answerPasskeys(hideOn: string): void {
  if (typeof PublicKeyCredential === 'undefined' || typeof CredentialsContainer === 'undefined') return;
  // Google chọn bước passkey hay mật khẩu theo việc trình duyệt có hỗ trợ hay không.
  const hidden = location.hostname === hideOn;
  const refuse = (): Promise<never> => Promise.reject(new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError'));
  const container = CredentialsContainer.prototype;
  const { get, create } = container;
  const replace = (target: object, name: string, value: unknown): void => void Object.defineProperty(target, name, { value, configurable: true, writable: true, enumerable: true });

  const maybeUsb = ({ allowCredentials }: PublicKeyCredentialRequestOptions): boolean =>
    (allowCredentials ?? []).some(({ transports }) => !transports?.length || transports.some((t) => t === 'usb' || t === 'nfc' || t === 'ble'));
  replace(container, 'get', function (this: CredentialsContainer, options?: CredentialRequestOptions) {
    if (!options?.publicKey) return get.call(this, options);
    if (options.mediation === 'conditional') {
      // Kiểu chờ sẵn trong ô nhập: không có passkey thì cứ im lặng tới khi trang hủy.
      const { signal } = options;
      return new Promise((_, fail) => {
        if (signal?.aborted) fail(signal.reason as Error);
        signal?.addEventListener('abort', () => fail(signal.reason as Error), { once: true });
      });
    }
    return hidden || !maybeUsb(options.publicKey) ? refuse() : get.call(this, options);
  });
  replace(container, 'create', function (this: CredentialsContainer, options?: CredentialCreationOptions) {
    const wanted = options?.publicKey?.authenticatorSelection;
    const passkey = wanted?.authenticatorAttachment !== 'cross-platform' && (wanted?.authenticatorAttachment === 'platform' || wanted?.residentKey === 'required' || wanted?.requireResidentKey);
    return options?.publicKey && (hidden || passkey) ? refuse() : create.call(this, options);
  });

  const no = (): Promise<boolean> => Promise.resolve(false);
  const type = PublicKeyCredential as unknown as Record<string, unknown>;
  replace(type, 'isUserVerifyingPlatformAuthenticatorAvailable', no);
  if ('isConditionalMediationAvailable' in type) replace(type, 'isConditionalMediationAvailable', no);
  const capabilities = type['getClientCapabilities'] as (() => Promise<object>) | undefined;
  if (capabilities) {
    replace(type, 'getClientCapabilities', async () => ({
      ...(await capabilities.call(type)), conditionalCreate: false, conditionalGet: false, hybridTransport: false, passkeyPlatformAuthenticator: false, userVerifyingPlatformAuthenticator: false
    }));
  }
  if (hidden) delete (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential;
}

export const passkeysWork = (platform: string): boolean => platform === 'win32';
export const PASSKEY_SCRIPT = `(${answerPasskeys.toString()})(${JSON.stringify(IDENTIFY_HOST)});`;
/** Cho tiện ích kèm sẵn; khung ngoài cùng đã có preload lo, và làm lại ở đó sẽ đè lên tiện ích giữ mật khẩu có passkey riêng. */
export const PASSKEY_FRAME_SCRIPT = `if (self !== top) ${PASSKEY_SCRIPT}`;
