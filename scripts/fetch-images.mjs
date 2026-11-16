// Downloads a curated Unsplash corpus for the Visualize prototype.
// Images are used under the Unsplash License. Each URL is validated with sharp
// and failures are skipped, so this is safe to re-run.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public', 'pins', 'raw');
const TMP = path.join(ROOT, 'scripts', '.tmp');

const CANDIDATES = {
  interiors: [
    '1522708323590-d24dbb6b0267', '1493809842364-78817add7ffb', '1616486338812-3dadae4b4ace',
    '1615874959474-d609969a20ed', '1586023492125-27b2c045efd7', '1600585154340-be6161a56a0c',
    '1600210492486-724fe5c67fb0', '1600566753086-00f18fb6b3ea', '1600607687939-ce8a6c25118c',
    '1600585154526-990dced4db0d', '1618221195710-dd6b41faaea6', '1616594039964-ae9021a400a0',
    '1615529182904-14819c35db37', '1616137466211-f939a420be84', '1598928506311-c55ded91a20c',
    '1567016432779-094069958ea5', '1555041469-a586c61ea9bc', '1550581190-9c1c48d21d6c',
    '1615529162924-f8605388461d', '1616486029423-aaa4789e8c9a', '1615873968403-89e068629265',
    '1583845112203-29329902332e', '1583847268964-b28dc8f51f92', '1594026112284-02bb6f3352fe',
    '1524758631624-e2822e304c36', '1497366811353-6870744d04b2', '1497366216548-37526070297c'
  ],
  architecture: [
    '1487958449943-2429e8be8625', '1511818966892-d7d671e672a2', '1449824913935-59a10b8d2000',
    '1519710164239-da123dc03ef4', '1486406146926-c627a92ad1ab', '1470723710355-95304d8aece4',
    '1460317442991-0ec209397118', '1488972685288-c3fd157d7c7a', '1481253127861-534498168948',
    '1479839672679-a46483c0e7c8', '1518005020951-eccb494ad742', '1494526585095-c41746248156',
    '1512917774080-9991f1c4c750', '1494145904049-0dca59b4bbad', '1516455590571-18256e5bb9ff',
    '1519501025264-65ba15a82390', '1480714378408-67cf0d13bc1b', '1444723121867-7a241cacace9',
    '1449157291145-7efd050a4d0e'
  ],
  botanicals: [
    '1416879595882-3373a0480b5b', '1463320726281-696a485928c7', '1501004318641-b39e6451bec6',
    '1497250681960-ef046c08a56e', '1509423350716-97f9360b4e09', '1485955900006-10f4d324d411',
    '1520412099551-62b6bafeb5bb', '1466781783364-36c955e42a7f', '1459156212016-c812468e2115',
    '1512428813834-c702c7702b78', '1493552152660-f915ab47ae9d', '1524594152303-9fd13543fe6e',
    '1462530260150-162092dbf011', '1519332016950-32d39a3bcc7e'
  ],
  ceramics: [
    '1567538096630-e0c55bd6374c', '1578749556568-bc2c40e68b61', '1493106641515-6b5631de4bb9',
    '1602028915047-37269d1a73f7', '1584589167171-541ce45f1eea', '1565193566173-7a0ee3dbe261',
    '1610701596007-11502861dcfa', '1578500494198-246f612d3b3d', '1525974160448-038dacadcc71'
  ],
  food: [
    '1504674900247-0877df9cc836', '1476224203421-9ac39bcb3327', '1482049016688-2d3e1b311543',
    '1512621776951-a57141f2eefd', '1490645935967-10de6ba17061', '1540189549336-e6e99c3679fe',
    '1565299624946-b28f40a0ae38', '1567620905732-2d1ec7ab7445', '1546069901-ba9599a7e63c',
    '1498837167922-ddd27525d352', '1473093295043-cdd812d0e601', '1447078806655-40579c2520d6',
    '1484723091739-30a097e8f929', '1493770348161-369560ae357d', '1517248135467-4c7edcad34c4',
    '1414235077428-338989a2e8c0'
  ],
  fashion: [
    '1483985988355-763728e1935b', '1515886657613-9f3515b0c78f', '1490481651871-ab68de25d43d',
    '1529139574466-a303027c1d8b', '1509631179647-0177331693ae', '1441986300917-64674bd600d8',
    '1523381210434-271e8be1f52b', '1445205170230-053b83016050', '1539109136881-3be0616acf4b',
    '1485968579580-b6d095142e6e', '1487222477894-8943e31ef7b2', '1496747611176-843222e1e57c',
    '1524504388940-b1c1722653e1', '1502823403499-6ccfcf4fb453', '1517841905240-472988babdf9'
  ],
  landscapes: [
    '1470770841072-f978cf4d019e', '1441974231531-c6227db76b6e', '1500534314209-a25ddb2bd429',
    '1469474968028-56623f02e42e', '1447752875215-b2761acb3c5d', '1507525428034-b723cf961d3e',
    '1519681393784-d120267933ba', '1506905925346-21bda4d32df4', '1454496522488-7a8e488e8606',
    '1518837695005-2083093ee35b', '1472214103451-9374bd1c798e', '1475924156734-496f6cac6ec1',
    '1501785888041-af3ef285b470', '1426604966848-d7adac402bff', '1465146344425-f00d5f5c8f07',
    '1490750967868-88aa4486c946'
  ],
  wellness: [
    '1544367567-0f2fcb009e0b', '1506126613408-eca07ce68773', '1518611012118-696072aa579a',
    '1495474472287-4d71bcdd2085', '1447933601403-0c6688de566e', '1509042239860-f550ce710b93',
    '1511920170033-f8396924c348', '1521302080334-4bebac2763a6', '1506372023823-741c83b836fe',
    '1540555700478-4be289fbecef', '1519823551278-64ac92734fb1', '1602874801006-e26f0e4b1d1a',
    '1603006905003-be475563bc59'
  ],
  textures: [
    '1550859492-d5da9d8e45f3', '1541961017774-22349e4a1262', '1577083552431-6e5fd01aa342',
    '1549490349-8643362247b5', '1579783902614-a3fb3927b6a5', '1547891654-e66ed7ebb968',
    '1557672172-298e090bd0f1', '1550684848-fac1c5b4e853', '1558591710-4b4a1ae0f04d',
    '1533158326339-7f3cf2404354', '1557682250-33bd709cbe85', '1557683316-973673baf926',
    '1557682224-5b8590cd9ec5', '1557682260-96773eb01377'
  ]
};

await mkdir(OUT, { recursive: true });
await mkdir(TMP, { recursive: true });

const jobs = [];
for (const [group, ids] of Object.entries(CANDIDATES)) {
  for (const id of ids) jobs.push({ id, group });
}

const results = [];
let cursor = 0;
async function worker() {
  while (cursor < jobs.length) {
    const job = jobs[cursor++];
    const file = path.join(OUT, `${job.id}.jpg`);
    try {
      const url = `https://images.unsplash.com/photo-${job.id}?w=1000&q=82&fm=jpg&fit=max`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(30000),
        headers: { 'user-agent': 'VisualizeSeed/0.1 (prototype)' }
      });
      if (!res.ok) throw new Error(`http ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const meta = await sharp(buf).metadata();
      if (!meta.width || meta.width < 500) throw new Error(`too small ${meta.width}`);
      await writeFile(file, buf);
      results.push({ id: job.id, group: job.group, width: meta.width, height: meta.height });
      process.stdout.write('.');
    } catch (error) {
      process.stdout.write('x');
    }
  }
}

await Promise.all(Array.from({ length: 8 }, worker));
results.sort((a, b) => (a.group + a.id).localeCompare(b.group + b.id));
await writeFile(path.join(TMP, 'download-report.json'), JSON.stringify(results, null, 2));
console.log(`\nDownloaded ${results.length}/${jobs.length} images`);
