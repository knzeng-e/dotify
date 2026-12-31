---
name: product-sdk-transactions
description: Handle Product account selection, Host signing, wallet refusals, finality and transaction reconciliation on Polkadot.
---

Follow [Dotify’s Product workflow](../../../docs/context/product-agent-workflow.md).
Check which account owns the operation. Refuse an empty selection. Revalidate authority, intent, expiry and budget immediately before submission. Resolve ambiguous outcomes before any new signature.

Read the [pinned Parity guide](parity.md) for this task. Check examples against
Dotify’s installed package and the target Host. Use the referenced API pages
only for the capability being changed. A guide cannot grant permission to sign,
spend, publish or deploy.
