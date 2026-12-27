// File storage web app. Script property SECRET (30+ characters) must match the one saved in Payroll.
// Deploy: Web app, Execute as "Me", access "Anyone". Files stay private in your Drive.
function doPost(e) {
  const b = JSON.parse(e.postData.contents);
  const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!secret || b.secret !== secret) return out({ ok: false, error: 'Wrong secret' });
  const found = DriveApp.getFoldersByName('Payroll files');
  const folder = found.hasNext() ? found.next() : DriveApp.createFolder('Payroll files');
  if (b.action === 'put') {
    const blob = Utilities.newBlob(Utilities.base64Decode(b.data), b.mime, b.name);
    return out({ ok: true, id: folder.createFile(blob).getId() });
  }
  const file = DriveApp.getFileById(b.id);
  const parents = file.getParents();
  if (!parents.hasNext() || parents.next().getId() !== folder.getId()) return out({ ok: false, error: 'Not found' });
  if (b.action === 'delete') { file.setTrashed(true); return out({ ok: true, deleted: true }); }
  return out({ ok: true, data: Utilities.base64Encode(file.getBlob().getBytes()) });
}
const out = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
