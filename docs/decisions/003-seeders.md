# ADR-003: Operator-managed seeder peers

**Status:** accepted documentation baseline; availability and trust qualification required. **Requirements:** R001–R003, R006, R015.

Independent operator-managed seeders and bridge peers may join swarms, verify objects and exchange them using BT as ordinary peers. They provide bounded retained availability and extra upload across failure domains; they do not serve HTTP media or decode/re-encode it. The source remains responsible for producing and signing new objects; no peer can replace a lost source without authorised epoch transition. Retention, leases, privacy and egress budgets are explicit.

Relying only on voluntary viewers gives fragile availability; a central origin or CDN would violate the media rule. Seeders add operating cost, concentration and potential visibility of plaintext in a non-E2EE profile. Test independent failures, source loss, bridge saturation and the applicable ciphertext profile before claiming an availability target. Availability is not guaranteed after all holders disappear.
