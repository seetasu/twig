// ChatBranch Keychain helper.
// Reads a single JSON command from stdin and writes a single JSON result to stdout.
// Tokens are never passed as command-line arguments and are never logged.
import Foundation
import Security

func emit(_ object: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: object, options: []),
       let text = String(data: data, encoding: .utf8) {
        print(text)
    } else {
        print("{\"ok\":false,\"error\":\"输出编码失败\"}")
    }
}

func fail(_ message: String, _ status: OSStatus? = nil) -> Never {
    var result: [String: Any] = ["ok": false, "error": message]
    if let status = status { result["status"] = Int(status) }
    emit(result)
    exit(1)
}

guard let line = readLine(strippingNewline: true),
      let inputData = line.data(using: .utf8),
      let raw = try? JSONSerialization.jsonObject(with: inputData),
      let request = raw as? [String: Any],
      let op = request["op"] as? String else {
    fail("无效的请求")
}

func stage(_ value: String) {
    FileHandle.standardError.write(Data((value + "\n").utf8))
}
stage("request_received")
// Explicit user action may interact with SecurityAgent in the inherited GUI session.
SecKeychainSetUserInteractionAllowed(true)
let service = (request["service"] as? String) ?? "ChatBranch"
let account = (request["account"] as? String) ?? ""

func baseQuery() -> [String: Any] {
    return [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrAccount as String: account,
        kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    ]
}

switch op {
case "save":
    guard let encoded = request["data"] as? String,
          let blob = Data(base64Encoded: encoded) else {
        fail("缺少或损坏的凭证数据")
    }
    // 优先更新已有条目，保持旧 token 在写入过程中始终可用；仅在不存在时新增。
    let attributes: [String: Any] = [kSecValueData as String: blob]
    stage("security_call")
    var status = SecItemUpdate(baseQuery() as CFDictionary, attributes as CFDictionary)
    if status == errSecItemNotFound {
        var add = baseQuery()
        add[kSecValueData as String] = blob
        status = SecItemAdd(add as CFDictionary, nil)
    }
    stage("security_return")
    stage("sec_status=\(status)")
    guard status == errSecSuccess else {
        fail("Keychain 写入失败", status)
    }
    emit(["ok": true])

case "load":
    var query = baseQuery()
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var item: CFTypeRef?
    stage("security_call")
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    stage("security_return")
    stage("sec_status=\(status)")
    if status == errSecItemNotFound {
        emit(["ok": true, "data": ""])
        exit(0)
    }
    guard status == errSecSuccess, let blob = item as? Data else {
        fail("Keychain 读取失败", status)
    }
    emit(["ok": true, "data": blob.base64EncodedString()])

case "delete":
    stage("security_call")
    let status = SecItemDelete(baseQuery() as CFDictionary)
    stage("security_return")
    stage("sec_status=\(status)")
    if status != errSecSuccess && status != errSecItemNotFound {
        fail("Keychain 删除失败", status)
    }
    emit(["ok": true])

default:
    fail("未知操作")
}
