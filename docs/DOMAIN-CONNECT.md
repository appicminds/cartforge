# One-click domain setup (Domain Connect)

[Domain Connect](https://www.domainconnect.org) is the open standard behind "Connect
automatically" buttons. On **Settings → Domains**, a merchant whose DNS provider supports it
gets a **Connect with GoDaddy** (or Cloudflare, IONOS…) button. They sign in at their provider,
approve, and the provider adds every record: the website's, and the email records when the
store email is on that domain. They come back to the Domains page, which verifies straight away.

Everyone else (and every provider that hasn't accepted our templates yet) still sees the records
to add by hand, so nothing breaks while this is being set up.

## How it works

1. The API looks up `_domainconnect.<domain>` (a TXT record the DNS provider publishes) to find
   the provider, and asks the provider's API whether it has our template.
2. It builds the provider's approval link with the record values for this store (server IP,
   verification token, Resend's DKIM key…) and **signs** it with our private key. The provider
   checks the signature against our public key in DNS, so nobody else can send a merchant there
   with ShopsYard's name on it.
3. The provider adds the records and sends the merchant back to
   `https://shopsyard.com/admin/settings/domains/<domain id>?domain_connect=1`.

Only `brand.com` and `www.brand.com` get the button; deeper hostnames (`shop.brand.com`) are set
up by hand.

## Templates

Provider ID **`shopsyard.com`**. The templates are in `infrastructure/domain-connect/`:

| Service         | Records                                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `website`       | `A @` → `%ip%`, `CNAME www` → `%target%`, `TXT _shopsyard-verify` (or `_shopsyard-verify.www`) = `shopsyard-verify=%verify%` |
| `email`         | `TXT resend._domainkey` = `p=%dkimkey%`, `MX send` → `feedback-smtp.%region%.amazonses.com` (10), `SPFM send`, `CNAME rsend` |
| `website-email` | both of the above, in one approval                                                                                           |

Names and the fixed part of each value are in the template; only what differs per store or server
is a variable, as the Templates repository's quality rules ask. The website records come in groups
(`site`, `verify-apex`, `verify-www`, and `email` in `website-email`); the link names the groups to
apply (`groupId`), so `www.brand.com` gets its own verification record. SPF is an `SPFM` record,
which providers merge with any SPF already on `send`.

Check a template with the Templates repository's linter before submitting it:

```bash
go install github.com/Domain-Connect/dc-template-linter@latest
```

```bash
dc-template-linter -merge-or-fail infrastructure/domain-connect/shopsyard.com.website.json
```

The merchant's own inbox is never touched: no MX on the domain itself. The email template is used
only when Resend's records for the domain have exactly those names; otherwise the website template
is used and the email records stay manual. If any of these records change, bump `version` in the
template and submit it again.

## Setting it up (once)

### 1. Make the signing key

On any computer with OpenSSL:

```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out dc-private.pem
```

```bash
openssl pkey -in dc-private.pem -pubout -outform DER | base64 -w0
```

```bash
openssl pkcs8 -topk8 -nocrypt -in dc-private.pem -outform DER | base64 -w0
```

The second command prints the **public key**, the third the **private key** as one line. Keep
`dc-private.pem` somewhere safe and never commit it.

### 2. Publish the public key

At shopsyard.com's DNS, add a TXT record:

| Type | Name    | Value                        |
| ---- | ------- | ---------------------------- |
| TXT  | `_dck1` | `p=1,a=RS256,d=<public key>` |

A TXT value is at most 255 characters per string. If your DNS provider doesn't split long values
itself, split the key over several records on the same name: `p=1,a=RS256,d=<first part>`,
`p=2,a=RS256,d=<second part>`, and so on.

### 3. Give the server the private key

Like the Resend key, it goes in `extra.env` (see `docs/DEPLOY-SERVER.md`):

```bash
docker run --rm -it -v shopsyard_secrets:/s alpine sh -c 'read -s -p "Domain Connect private key: " k; echo; printf "DOMAIN_CONNECT_PRIVATE_KEY=%s\n" "$k" >> /s/extra.env'
```

Then restart the project. `DOMAIN_CONNECT_KEY_HOST` defaults to `_dck1`; change it only when you
rotate keys (publish `_dck2`, switch, then remove `_dck1`). The server also needs `PLATFORM_IP`.

### 4. Submit the templates

Open a pull request at <https://github.com/Domain-Connect/Templates> adding the three files from
`infrastructure/domain-connect/`, following that repository's README (it runs a linter on the
templates). A square logo URL (`logoUrl`) can be added there if the reviewers ask for one.

### 5. Ask the providers to turn it on

Accepted templates are picked up by the providers, but most big ones onboard each service
provider: GoDaddy, Cloudflare, IONOS and others each have a Domain Connect onboarding contact or
form, and usually want a company contact. This takes weeks. Until a provider has our template,
its merchants keep seeing the manual records; the button appears on its own once the provider
answers "yes" to our template.
