import { checkBulletinTrackBackup } from '../services/bulletinTrackBackup.js';

const controller = new AbortController();
const stop = () => controller.abort();
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
try {
  const [descriptor, ...extra] = process.argv.slice(2);
  if (!descriptor || extra.length) throw new Error('Expected one private descriptor');
  console.log(JSON.stringify(await checkBulletinTrackBackup(descriptor, controller.signal)));
} catch {
  console.error('BULLETIN_TRACK_BACKUP_INCOMPLETE. Check the private descriptor, pinned plan and all required archives.');
  process.exitCode = 1;
} finally {
  process.removeListener('SIGINT', stop);
  process.removeListener('SIGTERM', stop);
}
