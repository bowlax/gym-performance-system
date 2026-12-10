import AuthenticationServices
import Foundation

/// Obtains a broker JWT after the member chooses to connect (#31).
///
/// Real TeamUp auth (#17) opens the broker authorize route in a browser and
/// returns with a token. The stub path mints immediately. UI calls only this
/// protocol — swapping implementations must not restructure screens.
protocol ConnectAuthClient: Sendable {
    func authenticate(deviceMemberId: UUID) async throws -> BrokerSession
}

/// Dev/simulator auth against the stub broker. Same shape as production:
/// call `authenticate` → receive `BrokerSession`.
/// DEBUG only — Release builds must use `OAuthConnectAuthClient`.
#if DEBUG
struct StubConnectAuthClient: ConnectAuthClient {
    private let broker: StubTeamUpTokenBroker

    init(broker: StubTeamUpTokenBroker) {
        self.broker = broker
    }

    init(brokerURL: URL, publishableKey: String) {
        self.broker = StubTeamUpTokenBroker(
            brokerURL: brokerURL,
            publishableKey: publishableKey
        )
    }

    func authenticate(deviceMemberId: UUID) async throws -> BrokerSession {
        try await broker.mintStubSession(deviceMemberId: deviceMemberId)
    }
}
#endif

/// Production TeamUp OAuth client using ASWebAuthenticationSession (#17).
///
/// Opens the broker authorize URL in a system browser sheet. The broker
/// redirects back to `gymperformance://connect?code=...`. This client
/// redeems that one-time code for the Supabase session.
struct OAuthConnectAuthClient: ConnectAuthClient {
    static let callbackScheme = "gymperformance"
    static let callbackHost = "connect"
    static let callbackURL = "\(callbackScheme)://\(callbackHost)"

    private let brokerAuthorizeURL: URL
    private let publishableKey: String
    /// Injectable for tests — production uses ASWebAuthenticationSession.
    private let openAuthorize: @Sendable (URL) async throws -> URL

    init(
        brokerAuthorizeBaseURL: URL,
        publishableKey: String,
        openAuthorize: @escaping @Sendable (URL) async throws -> URL
    ) {
        self.brokerAuthorizeURL = brokerAuthorizeBaseURL
        self.publishableKey = publishableKey
        self.openAuthorize = openAuthorize
    }

    /// Convenience: creates an instance wired to ASWebAuthenticationSession.
    @MainActor
    init(brokerAuthorizeBaseURL: URL, publishableKey: String) {
        self.brokerAuthorizeURL = brokerAuthorizeBaseURL
        self.publishableKey = publishableKey
        self.openAuthorize = { url in
            try await Self.openWithASWebAuthSession(url: url)
        }
    }

    func authenticate(deviceMemberId: UUID) async throws -> BrokerSession {
        let authorizeURL = try Self.authorizeURL(
            brokerAuthorizeBaseURL: brokerAuthorizeURL,
            deviceMemberId: deviceMemberId
        )
        let callbackURL = try await openAuthorize(authorizeURL)
        let loginCode = try Self.loginCode(fromCallbackURL: callbackURL)
        return try await redeemLoginCode(
            loginCode,
            deviceMemberId: deviceMemberId
        )
    }

    // MARK: - ASWebAuthenticationSession

    @MainActor
    private static func openWithASWebAuthSession(url: URL) async throws -> URL {
        try await withCheckedThrowingContinuation { continuation in
            let session = ASWebAuthenticationSession(
                url: url,
                callbackURLScheme: callbackScheme
            ) { callbackURL, error in
                if let error {
                    continuation.resume(throwing: error)
                } else if let callbackURL {
                    continuation.resume(returning: callbackURL)
                } else {
                    continuation.resume(
                        throwing: ASWebAuthenticationSessionError(
                            .canceledLogin
                        )
                    )
                }
            }
            session.prefersEphemeralWebBrowserSession = false
            session.presentationContextProvider = ASWebAuthPresentationContext.shared
            session.start()
        }
    }

    // MARK: - Callback parsing

    /// The redirect carries a one-time code, not the session.
    static func loginCode(fromCallbackURL url: URL) throws -> String {
        let pairs = rawQueryPairs(from: url)
        for pair in pairs {
            guard pair.hasPrefix("code=") else { continue }
            let raw = decodeQueryValue(String(pair.dropFirst("code=".count)))
            if isLoginCode(raw) { return raw }
        }
        throw SyncError.invalidBrokerToken("OAuth callback missing login code")
    }

    static func session(fromRedeemJSON data: Data) throws -> BrokerSession {
        let object = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        let access =
            (object?["access_token"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            ?? (object?["token"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        guard let access else {
            throw SyncError.invalidBrokerToken("Broker response did not include token")
        }
        let refresh = (object?["refresh_token"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let expiresAt: Date?
        if let expiresAtSeconds = object?["expires_at"] as? Double {
            expiresAt = Date(timeIntervalSince1970: expiresAtSeconds)
        } else if let expiresAtSeconds = object?["expires_at"] as? Int {
            expiresAt = Date(timeIntervalSince1970: TimeInterval(expiresAtSeconds))
        } else {
            expiresAt = nil
        }
        return BrokerSession(
            token: access,
            refreshToken: refresh,
            expiresAt: expiresAt
        )
    }

    private func redeemLoginCode(
        _ loginCode: String,
        deviceMemberId: UUID
    ) async throws -> BrokerSession {
        var request = URLRequest(url: brokerAuthorizeURL)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(publishableKey)", forHTTPHeaderField: "Authorization")
        request.setValue(publishableKey, forHTTPHeaderField: "apikey")
        let body: [String: String] = [
            "loginCode": loginCode,
            "deviceMemberId": deviceMemberId.uuidString,
        ]
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw SyncError.brokerRejected(statusCode: -1, detail: "No HTTP response")
        }
        guard (200 ... 299).contains(http.statusCode) else {
            throw SyncError.brokerRejected(
                statusCode: http.statusCode,
                detail: "Login code redeem failed"
            )
        }
        return try Self.session(fromRedeemJSON: data)
    }

    static func authorizeURL(
        brokerAuthorizeBaseURL: URL,
        deviceMemberId: UUID
    ) throws -> URL {
        var components = URLComponents(
            url: brokerAuthorizeBaseURL,
            resolvingAgainstBaseURL: false
        )
        components?.queryItems = [
            URLQueryItem(name: "oauth", value: "authorize"),
            URLQueryItem(name: "deviceMemberId", value: deviceMemberId.uuidString),
            URLQueryItem(name: "surface", value: "ios"),
            URLQueryItem(name: "returnUrl", value: callbackURL),
        ]
        guard let authorizeURL = components?.url else {
            throw SyncError.cloudNotConfigured
        }
        return authorizeURL
    }

    private static func isLoginCode(_ value: String) -> Bool {
        guard value.count == 43 else { return false }
        let allowed = CharacterSet(
            charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
        )
        return value.unicodeScalars.allSatisfy { allowed.contains($0) }
    }

    /// Extracts query pairs robustly, handling a second `?` in place of `&`.
    private static func rawQueryPairs(from url: URL) -> [String] {
        let urlString = url.absoluteString
        guard let queryStart = urlString.firstIndex(of: "?") else { return [] }
        let queryString = String(urlString[urlString.index(after: queryStart)...])
        return queryString.components(separatedBy: CharacterSet(charactersIn: "&?"))
    }

    private static func decodeQueryValue(_ raw: String) -> String {
        raw.removingPercentEncoding ?? raw
    }
}

// MARK: - ASWebAuthenticationSession presentation

private final class ASWebAuthPresentationContext: NSObject,
    ASWebAuthenticationPresentationContextProviding
{
    static let shared = ASWebAuthPresentationContext()

    func presentationAnchor(for _: ASWebAuthenticationSession) -> ASPresentationAnchor {
        // Return the key window's scene window for the auth sheet.
        guard let scene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive }),
              let window = scene.windows.first(where: { $0.isKeyWindow })
        else {
            return ASPresentationAnchor()
        }
        return window
    }
}
