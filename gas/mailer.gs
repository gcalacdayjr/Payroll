// Mail web app. Script property SECRET (30+ characters) must match the one saved in Payroll.
// Deploy: Web app, Execute as "Me", access "Anyone".
function doPost(e) {
  const b = JSON.parse(e.postData.contents);
  const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!secret || b.secret !== secret) return out({ ok: false, error: 'Wrong secret' });
  if (MailApp.getRemainingDailyQuota() < 1) return out({ ok: false, quota: true, error: 'Daily limit reached' });
  MailApp.sendEmail({ to: b.to, subject: b.subject, body: b.body });
  return out({ ok: true });
}
const out = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
