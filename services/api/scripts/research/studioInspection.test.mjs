import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectionRecord } from '../../../../web/src/features/artist-studio/storage-trial/inspection.ts';
import { archiveFixture } from '../../src/services/artistTrialAudit.fixture.ts';
import { prepareTrialReview } from '../../src/services/artistTrialRecord.ts';
import { auditArtistTrial } from '../../src/services/artistTrialAudit.ts';

for (const stage of ['registered', 'prepaid-delivered', 'recurring-charged', 'first-retired', 'closed']) {
  test('the Studio export passes the operator check at ' + stage, async () => {
    const { policy, record, rpc } = archiveFixture(stage);
    const { snapshot, account, blocks, book } = record;
    // The Studio uses bigint counters and keeps retention for the next wallet review.
    const read = { ...snapshot, retention: 200, store: BigInt(snapshot.store), renew: BigInt(snapshot.renew), shared: BigInt(snapshot.shared) };
    const wire = JSON.parse(inspectionRecord(account, blocks, book, read));
    const review = prepareTrialReview(policy, wire);
    assert.deepEqual(wire, record);
    const result = await auditArtistTrial(review, rpc, new AbortController().signal);
    assert.equal(result.checkpoint, stage);
    assert.equal(result.result, 'archive-observed');
    assert.equal(read.retention, 200);
    const pending = { ...book, pending: book.receipts[0] };
    assert.throws(() => prepareTrialReview(policy, JSON.parse(inspectionRecord(account, blocks, pending, read))));
  });
}
