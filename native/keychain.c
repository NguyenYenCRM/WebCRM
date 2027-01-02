/**
 * Giữ nguyên khóa "WebCRM Safe Storage" trong Chuỗi khóa khi ứng dụng lên bản mới.
 *
 * macOS chỉ cho đúng bản ứng dụng đã tạo khóa đọc nó mà không hỏi (bản không có chữ ký Apple được nhận ra bằng cdhash, mỗi bản một khác).
 * Vì vậy bản cũ tự đọc khóa của mình rồi trao cho bản mới, và bản mới cất lại đúng khóa đó dưới tên nó.
 * Mọi lệnh ở đây đều tắt hộp hỏi mật khẩu: việc gì cần hỏi thì coi như không làm được.
 */
#include <Security/Security.h>
#include <node_api.h>
#include <string.h>

#pragma clang diagnostic ignored "-Wdeprecated-declarations"

#define SERVICE "WebCRM Safe Storage"
/** Bản dự phòng trong lúc thay, để tắt máy giữa chừng cũng không mất khóa. */
#define SPARE "WebCRM Safe Storage (dang chuyen)"
#define MAX 256

typedef struct { char account[MAX]; UInt32 accountLength; char key[MAX]; UInt32 keyLength; } Entry;

static OSStatus find(const char *service, SecKeychainItemRef *item) {
  return SecKeychainFindGenericPassword(NULL, (UInt32)strlen(service), service, 0, NULL, NULL, NULL, item);
}

static OSStatus readEntry(const char *service, Entry *entry, SecKeychainItemRef *item) {
  OSStatus status = find(service, item);
  if (status) return status;
  SecKeychainAttribute account = { kSecAccountItemAttr, 0, NULL };
  SecKeychainAttributeList list = { 1, &account };
  UInt32 length = 0;
  void *data = NULL;
  status = SecKeychainItemCopyContent(*item, NULL, &list, &length, &data);
  if (!status) {
    if (account.length > MAX || length == 0 || length > MAX) status = errSecParam;
    else {
      entry->accountLength = account.length;
      entry->keyLength = length;
      memcpy(entry->account, account.data, account.length);
      memcpy(entry->key, data, length);
    }
    SecKeychainItemFreeContent(&list, data);
  }
  if (status) { CFRelease(*item); *item = NULL; }
  return status;
}

static OSStatus add(SecKeychainRef keychain, const char *service, const Entry *entry) {
  return SecKeychainAddGenericPassword(keychain, (UInt32)strlen(service), service, entry->accountLength, entry->account, entry->keyLength, entry->key, NULL);
}

static void dropSpare(void) {
  SecKeychainItemRef item = NULL;
  if (find(SPARE, &item)) return;
  SecKeychainItemDelete(item);
  CFRelease(item);
}

/** Lần trao trước dừng giữa chừng: khóa chính đã xóa mà chưa tạo lại. */
static OSStatus restore(void) {
  SecKeychainItemRef spare = NULL, item = NULL;
  if (find(SPARE, &spare)) return errSecSuccess;
  CFRelease(spare);
  OSStatus status = find(SERVICE, &item);
  if (!status) CFRelease(item);
  else if (status == errSecItemNotFound) {
    Entry entry;
    status = readEntry(SPARE, &entry, &spare);
    if (status) return status;
    CFRelease(spare);
    status = add(NULL, SERVICE, &entry);
    memset_s(&entry, sizeof entry, 0, sizeof entry);
  }
  if (!status) dropSpare();
  return status;
}

static OSStatus claim(const Entry *entry) {
  SecKeychainItemRef item = NULL;
  SecKeychainRef keychain = NULL;
  OSStatus status = find(SERVICE, &item);
  if (status) return status;
  status = SecKeychainItemCopyKeychain(item, &keychain);
  if (!status) {
    dropSpare();
    // Không tạo được bản dự phòng thì cũng không tạo lại được khóa chính: dừng trước khi xóa.
    status = add(keychain, SPARE, entry);
    if (!status) status = SecKeychainItemDelete(item);
    if (!status) status = add(keychain, SERVICE, entry);
    if (!status) dropSpare();
    CFRelease(keychain);
  }
  CFRelease(item);
  return status;
}

static napi_value number(napi_env env, OSStatus status) {
  napi_value value;
  napi_create_int32(env, status, &value);
  return value;
}

/** read(): [tài khoản, khóa], hoặc mã lỗi. */
static napi_value Read(napi_env env, napi_callback_info info) {
  Boolean asks = true;
  SecKeychainGetUserInteractionAllowed(&asks);
  SecKeychainSetUserInteractionAllowed(false);
  Entry entry;
  SecKeychainItemRef item = NULL;
  OSStatus status = readEntry(SERVICE, &entry, &item);
  SecKeychainSetUserInteractionAllowed(asks);
  if (status) return number(env, status);
  CFRelease(item);
  napi_value result, part;
  napi_create_array_with_length(env, 2, &result);
  napi_create_buffer_copy(env, entry.accountLength, entry.account, NULL, &part);
  napi_set_element(env, result, 0, part);
  napi_create_buffer_copy(env, entry.keyLength, entry.key, NULL, &part);
  napi_set_element(env, result, 1, part);
  memset_s(&entry, sizeof entry, 0, sizeof entry);
  return result;
}

/** claim(tài khoản, khóa): mã lỗi, 0 là xong. */
static napi_value Claim(napi_env env, napi_callback_info info) {
  size_t count = 2, accountLength = 0, keyLength = 0;
  napi_value args[2];
  void *account = NULL, *key = NULL;
  if (napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 2
    || napi_get_buffer_info(env, args[0], &account, &accountLength) != napi_ok || napi_get_buffer_info(env, args[1], &key, &keyLength) != napi_ok
    || accountLength > MAX || keyLength == 0 || keyLength > MAX) return number(env, errSecParam);
  Entry entry = { .accountLength = (UInt32)accountLength, .keyLength = (UInt32)keyLength };
  if (accountLength) memcpy(entry.account, account, accountLength);
  memcpy(entry.key, key, keyLength);
  SecKeychainSetUserInteractionAllowed(false);
  OSStatus status = claim(&entry);
  SecKeychainSetUserInteractionAllowed(true);
  memset_s(&entry, sizeof entry, 0, sizeof entry);
  return number(env, status);
}

/** restore(): mã lỗi, 0 là không có gì phải sửa hoặc đã sửa xong. */
static napi_value Restore(napi_env env, napi_callback_info info) {
  SecKeychainSetUserInteractionAllowed(false);
  OSStatus status = restore();
  SecKeychainSetUserInteractionAllowed(true);
  return number(env, status);
}

NAPI_MODULE_INIT() {
  const napi_property_descriptor all[] = {
    { "read", NULL, Read, NULL, NULL, NULL, napi_enumerable, NULL },
    { "claim", NULL, Claim, NULL, NULL, NULL, napi_enumerable, NULL },
    { "restore", NULL, Restore, NULL, NULL, NULL, napi_enumerable, NULL }
  };
  napi_define_properties(env, exports, 3, all);
  return exports;
}
