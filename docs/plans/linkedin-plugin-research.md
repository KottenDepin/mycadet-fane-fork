# LinkedIn plugin: L0 research

Track B, phase L0. Scope: a Cadet plugin for the user's **personal** LinkedIn
account (no company page). The goals are to read posts and messages, draft
posts and replies, and publish only after explicit approval.

Sources were fetched on 2026-11-30 from LinkedIn's official developer docs
(learn.microsoft.com, API version `li-lms-2026-11`) and LinkedIn's legal and
help pages. Quotes are verbatim. Numbered references point to the
[Sources](#sources) list.

## TL;DR

| Feature | Viable path | Access | Recommendation |
|---|---|---|---|
| Draft posts and replies | None needed (LLM only) | — | **L1, ship first.** |
| Publish a post as the member | `POST /rest/posts`, scope `w_member_social` | **Open, self-serve** ("Share on LinkedIn") | **API (L2).** Every publish goes through a confirm gate. |
| Sign-in / identity | OIDC `openid profile email`, `/v2/userinfo` | **Open, self-serve** | **API (L2)**, in the same app as Share. |
| Read the member's own posts | `GET /rest/posts?q=author`, scope `r_member_social` | **Closed** ("not accepting access requests") | Not available. Cadet keeps its own log of posts it published (URN + text). EEA/CH users can use DMA (see below). |
| Post analytics | `memberCreatorPostAnalytics`, scope `r_member_postAnalytics` | **Vetted** Community Management API (dev tier, then standard tier with screencast + sign-off) | **API (L3), managed mode only.** Apply with Cadet's cloud app. Not realistic in your-own mode. |
| Read messages | No member API. Compliance (closed). DMA changelog (`INBOX`, messaging events), EEA + Switzerland only | DMA self-serve: open to EEA/CH members for their own data | **DMA self-serve (optional L3b) for EEA/CH users only.** Otherwise not supported. |
| Send messages / replies | Messages API, approved partners only, needs an explicit member action per message | **Partner-only** | **Not supported.** Cadet drafts the reply; the user sends it in LinkedIn. |
| Anything through the logged-in web UI | Browser automation | **Prohibited** by the User Agreement §8.2 and the help center | **Do not build L4.** The terms review fails. |

**Bottom line:** use the API for everything LinkedIn opens to individual
developers: OIDC sign-in plus `w_member_social` for posting. Add analytics
through a Cadet-owned Community Management app once LinkedIn vets it. Reading
messages is only possible through DMA, and only for EEA/Switzerland users.
Do not use the browser path for any feature: LinkedIn's terms ban using
automation to post, message, or scrape the site.

---

## 1. Posting as a personal member

**Product:** "Share on LinkedIn". "add the Share on LinkedIn product which will grant you w_member_social." [1]

**Scope:** `w_member_social`: "Post, comment, and like posts on behalf of an authenticated member." [2]

**Access:** open. getting-access lists Share on LinkedIn / `w_member_social` under Open Permissions that "may be added via self-service". It also says: "Open Permissions are the only permissions that are available to all developers without special approval." [5]

**Endpoints:**
- Current: `POST https://api.linkedin.com/rest/posts`. "The Posts API replaces the ugcPosts API." [2]
- Legacy: `POST https://api.linkedin.com/v2/ugcPosts` [1]
- Headers: "All APIs require the request header Linkedin-Version: {Version in YYYYMM format}. All APIs require the request header X-Restli-Protocol-Version: 2.0.0" [2]
- Pin a version and track sunsets: "The Marketing Version 202601 (Marketing January 2026) will be sunset on January 15, 2027." [2]

**Author:** the person URN, `urn:li:person:{id}`. The Share docs send you to the OIDC page "to retrieve the Person URN" [1], and that page exposes `sub` from `/v2/userinfo` [3]. The docs don't say outright that `sub` is the person id. The discovery document lists `"subject_types_supported": ["pairwise"]` [3], so L2 must confirm the mapping against a real account before relying on it.

**Content types for organic posts:** Text, Images, Videos, Documents, Article, MultiImage, Poll and Celebration are supported. Carousels are sponsored only. [2]
- Images need an image URN (`urn:li:image:{id}`) from the Images API first. Videos and documents work the same way through their own APIs. [2]
- Article posts: "The Posts API does not support URL scraping for article post creation". The caller must set the thumbnail, title and description. [2]

**Rate limits:** Share on LinkedIn allows "Member 150 Requests / Application 100,000 Requests" per day (UTC) [1]. The Posts API page gives no numbers [2].

**Terms constraint:** API Terms §3.1 forbids using "the Content or the APIs to automate posting on the LinkedIn Services." [11]
- Design consequence: every publish must follow an explicit, per-post user approval of the final text.
- No unattended scheduled posting, and no "auto-publish" setting.
- A "post at 9am" feature would need the user to confirm at publish time. Treat it as out of scope until legal reads §3.1 more closely.

## 2. Authentication (OAuth 2.0 / OIDC)

From [3], [4] and [6]:

- **Product:** "Sign in with LinkedIn using OpenID Connect". Scopes `openid`, `profile`, `email`, all open and self-serve. [3][5]
- **Authorize URL:** `https://www.linkedin.com/oauth/v2/authorization`
- **Token URL:** `POST https://www.linkedin.com/oauth/v2/accessToken`
- **Userinfo:** `GET https://api.linkedin.com/v2/userinfo`. Fields: `sub`, `name`, `given_name`, `family_name`, `picture`, `locale`, `email`, `email_verified`. [3]
- **Authorization code:** "the authorization code has a 30-minute lifespan". [4]
- **Access tokens:** "Currently, all access tokens are issued with a 60-day lifespan." [4]
- **Refresh tokens:** "Programmatic refresh tokens are available for a limited set of partners." [4] They exist "for all approved Marketing Developer Platform (MDP) partners", last 60 days, and the refresh token itself lasts one year without sliding. [6]
  - A self-serve app gets **no refresh token**.
  - To renew, "go through the authorization process again". The consent screen is skipped while the member is still logged in and the old token is still valid. [4]
- **Scope changes:** "If you request a different scope than the previously granted scope, all the previous access tokens are invalidated." [4] Request the full scope set up front.
- **PKCE:** not documented. The page shows no `code_challenge` parameter. [4] Assume a confidential client using a client secret.
- **Consent on expiry:** API Terms §5.2: "When a particular Member's Member Token and OAuth Access Token expires, you must obtain that Member's consent again". [11]
  - API Terms §4: refresh "only when the Member is actually using your Application and not on an automated schedule." [11]
  - So Cadet must not silently re-authorize in the background. When the token expires, it shows a reconnect card.
- **Caveat:** "Sign In with LinkedIn using OpenID Connect does not verify user identities". [3]

## 3. Reading the member's own posts and analytics

**Reading posts is closed.**
- `r_member_social`: "Retrieve posts, comments, and likes on behalf of an authenticated member. This permission is restricted and is available to approved users only." [2]
- Community Management FAQ: "r_member_social is a closed permission. We're not accepting access requests at this time due to resource constraints." [7]

**Analytics can be applied for, through a vetted product.**
- API: `GET /rest/memberCreatorPostAnalytics`. "retrieves both single post or aggregated posts analytics for the authenticated member", with an entity finder (one post) and a `me` finder (all of the member's posts). [8]
- Scope: `r_member_postAnalytics`, "Retrieve your posts and their reporting data." [8] It is granted by the Community Management API. [9]
- Metrics (`me` finder): `IMPRESSION, MEMBERS_REACHED, RESHARE, REACTION, COMMENT, POST_SAVE, POST_SEND, LINK_CLICKS, PREMIUM_CTA_CLICKS, FOLLOWER_GAINED_FROM_CONTENT, PROFILE_VIEW_FROM_CONTENT`. The entity finder only has the first five. [8]
- Aggregation: `DAILY` or `TOTAL`. Some metrics have no daily breakdown. [8]
- Accuracy: "Data is best-effort accurate". [8]

**What access requires:**
- "Community Management API: Vetted Product with development and standard tiers." [7]
- Development tier: "You must complete your integration and testing within twelve months". Limits are 500 calls per app and 100 per member per day. [7][9]
- Standard tier: "provide a screencast video demonstrating each use case" [7], plus a "Technical Sign Off request by contacting your LinkedIn POC" [10].
- "Only request Community Management API Development Tier access with new developer applications that don't have access to other API products." [7] So it **must be a separate LinkedIn app** from the Share/OIDC app.
- The FAQ mentions creating the app "with the same company page" [7]. In practice the applicant needs a company page and an organisation behind the app. The legal-entity criteria are on the application form, which was not fetched (gap).

**Implications for Cadet:**
- Analytics is realistic only as a **managed-mode** integration: Cadet's cloud owns the vetted Community Management app and applies once.
- A user in your-own mode would need their own company page and LinkedIn vetting. Document this as unsupported.
- With `r_member_social` closed, the plugin can't list the member's posts from the API. Cadet records the URN it gets back from each publish (the response's `x-restli-id` header) in its own log. Daily-briefing analytics then query those URNs with the entity finder, or the `me` finder for totals.

## 4. Messages

**No open API exists to read or send personal messages.**

**Messages API (send only):**
- "Usage of this API is restricted to approved partners, subject to limitations via API agreement." [12]
- "A message must be associated with a specific member action. Member actions do not include an automated or scheduled event." [12]
- "Members must opt in to sending a message". [12]
- Reading is pointed at the Compliance Events API. [12]

**Compliance APIs:** "Compliance (Closed) … Access is closed and may not be requested." [5] They are meant "for enterprises in regulated industries". [13]

**DMA Member Data Portability (read only, EEA + Switzerland):** [14]–[18]
- Self-serve product: lets members "create an application to fetch that LinkedIn member's LinkedIn data". [15]
  - The app is created under the default page "Member Data Portability (Member) Default Company".
  - The member agrees to the T&C, and the token comes from the OAuth Token Generator Tool with scope `r_dma_portability_self_serve`.
  - It is "available only for LinkedIn members located in the European Economic Area and Switzerland". [15]
- 3rd-party product (`r_dma_portability_3rd_party`): needs a company page, business verification ("Personal email addresses will not pass") and EEA-only consent. [16]
- Snapshot API: `GET /rest/memberSnapshotData?q=criteria`, `Linkedin-Version: 202312` only. Returns historical data by domain. [17]
  - Useful domains: `INBOX` ("Messages sent and received in the member's inbox"), `MEMBER_SHARE_INFO` (the member's posts), `ARTICLES`, `ALL_COMMENTS`, `CONNECTIONS`. [19]
- Changelog API: `GET /rest/memberChangeLogs?q=memberAndApplication`. Returns events "from the time they consented … from the past 28 days". LinkedIn recommends polling "once an hour". Message events appear with `resourceName: "messages"`. [18]
- Every documented endpoint is a GET, so there is no write path. This is an inference; the docs never say "read-only" outright.

**Implications for Cadet:**
- For an EEA/Swiss user, DMA self-serve is the **only sanctioned way** to read their inbox and their own posts.
- The user creates their own DMA app and pastes the generated token, which is a manual-token credential rather than a redirect OAuth flow.
- Before building this, read the DMA product T&C (not fetched; gap) to confirm that feeding an assistant falls within its purpose.
- Replies stay **draft-only**. Cadet shows the draft, and the user sends it in LinkedIn.

## 5. Terms on automating the logged-in web UI

**User Agreement §8.2 "Don'ts"** (effective 3 Nov 2025) [20]. "You agree that you will not":
- "Develop, support or use software, devices, scripts, robots or any other means or processes (such as crawlers, browser plugins and add-ons or any other technology) to scrape or copy the Services, including profiles and other data from the Services;"
- "Use bots or other unauthorized automated methods to access the Services, add or download contacts, send or redirect messages, create, comment on, like, share, or re-share posts, or otherwise drive inauthentic engagement;"
- "use or attempt to use another's account (such as sharing log-in credentials or copying cookies)"

**Prohibited software help page** [21]:
- "we don't permit the use of any third party software, including "crawlers", bots, browser plug-ins, or browser extensions that scrape, modify the appearance of, or automate activity on LinkedIn's website."
- Members who use them "risk having their accounts restricted or shut down."

**API Terms §3.1** [11] forbids getting LinkedIn content by "scraping, crawling, spidering or using any other technology or software to access LinkedIn content outside the APIs".

**Professional Community Policies** [22]: "Don't do things to artificially increase engagement with your content."

**Verdict:**
- Reading messages through `cadet-browser-use` (extension, cdp-inspect or local mode) counts as scraping or automating activity.
- Typing and sending a message or post through the browser is expressly listed: "send or redirect messages, create … posts".
- Sharing session cookies with a headless browser hits the cookie clause.
- **L4 fails the terms review and should not be built.** The real risk is the user's account being restricted.
- Allowed instead: Cadet can *open* a LinkedIn URL in the user's browser so the user acts themselves. The user pastes the drafted reply and presses send, so no automation acts on the site.

## 6. How Cadet supports each path

### OAuth provider (`assistant/src/oauth/seed-providers.ts`)

A `linkedin` seed entry fits the existing shape. Compare `twitter`, and `monday` for a provider with no refresh token:

```ts
linkedin: {
  provider: "linkedin",
  authorizeUrl: "https://www.linkedin.com/oauth/v2/authorization",
  tokenExchangeUrl: "https://www.linkedin.com/oauth/v2/accessToken",
  // no refreshUrl: self-serve apps get no refresh token; 60-day access token
  userinfoUrl / pingUrl / identityUrl: "https://api.linkedin.com/v2/userinfo",
  identityResponsePaths: ["name"],
  baseUrl: "https://api.linkedin.com",
  defaultScopes: ["openid", "profile", "email", "w_member_social"],
  tokenEndpointAuthMethod: "client_secret_post", // check in L2
  injectionTemplates: [{ hostPattern: "api.linkedin.com", injectionType: "header",
    headerName: "Authorization", valuePrefix: "Bearer " }],
  dashboardUrl: "https://www.linkedin.com/developers/apps",
  category: "communication",
}
```

- **Token lifetime.** `token-persistence.ts` already records `expiresAt` and `hasRefreshToken: false`.
  - L2 has to check what the connection layer does when the token expires with no refresh token. It must show a reconnect card through `ui_show` / `oauth_connect`, not fail silently. That matches API Terms §5.2.
  - Add a reminder a few days before the 60 days run out.
- **Version header.** `Linkedin-Version` and `X-Restli-Protocol-Version` are per-request headers. They go on each `assistant oauth request` call or into the plugin's helper, not into `injectionTemplates`, which only carry the credential.
- **Modes.** Your-own mode works today: the user creates an app with Share + OIDC, which is self-serve, so the plugin needs a `provider-app-setups/linkedin.md` guide. Managed mode needs a Cadet Cloud LinkedIn app (`cloudServiceConfigKey`).
- **Analytics app.** It is a separate LinkedIn app, so model it as a second provider, e.g. `linkedin_analytics` with `r_member_postAnalytics`. It is enabled only in managed mode once Cadet's app is vetted.
- **Credentials** never leave the credential executor (CES). Requests go through `assistant oauth request`, which CES runs as `make_authenticated_request`, so the assistant never sees the token. This satisfies the guardrail.
- **DMA token** (optional). It is pasted, not granted by a redirect flow. That fits `manual-token-providers.ts`, e.g. `linkedin_dma: { fields: ["access_token"], accessField: "access_token" }`, still stored and used through CES.

### Plugin package (`plugins/mcp-catalog/linkedin/`)

- Every existing catalog entry points `mcp.json` at a vendor's remote MCP server (`streamable-http`), and the bundler requires a valid `mcp.json`.
- LinkedIn publishes no MCP server, so L2 has to choose one of these:
  - (a) ship a small Cadet-hosted or local MCP server wrapping the endpoints above;
  - (b) ship the integration as a skill (`skills/linkedin/`) plus the `integration.json` OAuth hookup, if the catalog allows a package without a remote MCP.
- Decide this at the start of L2. (b) is less work and matches how `twitter` is used today.

### Approval and logging

`skills/cadet-oauth-integrations/references/MAKING_REQUESTS.md` already requires side-effect requests to be gated with `assistant ui confirm`. For LinkedIn:
- The confirm dialog shows the **exact final text**, visibility (PUBLIC or CONNECTIONS) and any media. One approval covers one publish.
- An append-only log records the time, action, payload hash, the post URN returned, and who approved. CES audit logs cover the credential-use side.
- There is no bulk path: one post per approval and no batch endpoints. Stay well under the 150 calls per member per day.

### Browser use (`skills/cadet-browser-use`)

- Technically capable: the extension mode uses the user's real logged-in profile.
- Per section 5, it must not be used to read, scrape, post or message on linkedin.com. The plugin's skill text should say so explicitly.
- The only allowed use is opening a page for the user to act on.

### Daily briefing (`skills/daily-briefing`)

L3 adds a section with yesterday's post metrics, using the `me` finder with `DAILY` where supported and the entity finder for recent URNs. For DMA users it can also show unread-message highlights from the changelog.

## 7. Phase plan (revised)

- **L1, drafting:** no LinkedIn access. Post and reply drafting, a tone/voice profile, and length checks. The user copies the text.
- **L2, connect and publish:**
  - `linkedin` OAuth provider (OIDC + `w_member_social`) and the your-own setup guide.
  - Publish text, image and article posts through `/rest/posts` behind `ui confirm`.
  - Publish log, and a reconnect flow when the 60-day token expires.
  - Confirm the `sub` → person URN mapping.
- **L3, analytics:**
  - Apply for Community Management API (dev tier) under Cadet's company page, using a new, separate app.
  - Build `linkedin_analytics` in managed mode and the daily-briefing section.
  - Plan the standard-tier screencast and sign-off.
- **L3b (optional), EEA/CH reading:** DMA self-serve manual-token connector for inbox and own posts (changelog polled hourly, read-only). Gated on a DMA T&C review.
- **L4, browser automation:** **dropped.** It fails the terms review (UA §8.2, help a1341387, API ToU §3.1).

## Open questions / gaps

- Posts API numeric rate limits are not documented on the Posts page. The Share page says 150 per member per day.
- PKCE support is undocumented.
- Whether OIDC `sub` equals the person-URN id needs checking with a real token in L2.
- The legal-entity and verification criteria for Community Management API are on the application form, which was not fetched.
- The DMA self-serve T&C were not read. Check them before L3b.
- Which token-endpoint auth method LinkedIn expects (`client_secret_post` or basic) needs checking in L2.

## Sources

1. Share on LinkedIn: https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin
2. Posts API: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
3. Sign In with LinkedIn using OpenID Connect: https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2
4. Authorization Code Flow: https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow
5. Getting Access to LinkedIn APIs: https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access
6. Programmatic Refresh Tokens: https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens
7. Community Management API overview (incl. FAQ): https://learn.microsoft.com/en-us/linkedin/marketing/community-management/community-management-overview
8. Member Post Statistics (`memberCreatorPostAnalytics`): https://learn.microsoft.com/en-us/linkedin/marketing/community-management/members/post-statistics
9. Increasing Access (permissions and tiers): https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access
10. Community Management integration requirements: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/integration-requirements-community-management
11. LinkedIn API Terms of Use: https://www.linkedin.com/legal/l/api-terms-of-use
12. Messages API: https://learn.microsoft.com/en-us/linkedin/shared/integrations/communications/messages
13. Compliance API overview: https://learn.microsoft.com/en-us/linkedin/compliance/compliance-api/overview
14. DMA hub: https://learn.microsoft.com/en-us/linkedin/dma/
15. Member Data Portability (Member, self-serve): https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/member-data-portability-member/
16. Member Data Portability (3rd party): https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/member-data-portability-3rd-party/
17. Member Snapshot API: https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/member-snapshot-api
18. Member Changelog API: https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/member-changelog-api
19. Snapshot domains: https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/snapshot-domain
20. LinkedIn User Agreement (§8.2): https://www.linkedin.com/legal/user-agreement
21. Prohibited software and extensions: https://www.linkedin.com/help/linkedin/answer/a1341387
22. Professional Community Policies: https://www.linkedin.com/legal/professional-community-policies

Cadet code consulted: `assistant/src/oauth/seed-providers.ts`, `assistant/src/oauth/token-persistence.ts`, `assistant/src/oauth/manual-token-providers.ts`, `skills/cadet-oauth-integrations/` (incl. `references/MAKING_REQUESTS.md`), `skills/cadet-browser-use/SKILL.md`, `clients/docs/src/content/internals/credential-execution-service.md`, `docs/plugin-marketplace.md`, `plugins/mcp-catalog/*/mcp.json`, `skills/daily-briefing/SKILL.md`.
