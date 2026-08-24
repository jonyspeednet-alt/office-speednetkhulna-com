## Plan: Add Profit Share to MAC Partner + Verify partner_type Link Behavior

### Finding 1 — `partner_type` link behavior (No change needed)
The "New Partner" button in `ResellerList.jsx:154` uses `activeTab` (from `?tab=` URL param) to build `/add-reseller?partner_type=${activeTab}`. When viewing Channel Partner tab, the link correctly becomes `partner_type=channel_partner`. When viewing MAC tab, it's `mac_partner`. **This is correct and standard behavior.** The `partner_type` query param sets the default selection; the 3 type cards on the form still allow manual switching — this is expected.

### Change — Add Profit Share field for MAC Partner

**File:** `client/src/pages/AddReseller.jsx`

**What:** Show the "Profit Share (%)" field for both Channel Partners AND MAC Partners (currently channel-only).

**How:** Change the condition on line 763 from:
```jsx
{isChannelPartner && (
```
to:
```jsx
{(isChannelPartner || isMacPartner) && (
```

That's the only code change needed. The field (`profit_share_percentage`) already exists in the form state (initialized to `"0"` at line 40), is already included in the submit payload via `...form`, and the backend already stores it. We're just making it visible in the UI for MAC partners too.

The helper text "পার্টনারের কমিশন রেট (যেমন: ২০%)" applies equally well to MAC partners.

### Not included (separate concern):
- Distribution partners currently don't have profit share — not requested, so no change.
- The `channel_user_count` field remains channel-only — makes sense as MAC partners don't "bring users" in the same way.