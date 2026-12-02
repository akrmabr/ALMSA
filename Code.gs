/*
 * ALMSA Nomination Portal - Google Apps Script
 * Recipient: akrmabrahymk@gmail.com
 *
 * SETUP:
 * 1) Paste this entire file into Apps Script Code.gs.
 * 2) Run authorizeServices() once and approve permissions.
 * 3) Deploy > New deployment > Web app:
 *    Execute as: Me
 *    Who has access: Anyone
 * 4) Copy the /exec URL into config.js on GitHub Pages.
 * 5) At the actual opening time, run startNomination() ONCE.
 */

const SETTINGS = {
  recipient: 'akrmabrahymk@gmail.com',
  organization: 'رابطة طلاب كلية الطب بجامعة السلام',
  durationHours: 48,
  maxImageBytes: 1.5 * 1024 * 1024,
  timezone: 'Africa/Khartoum'
};

/** Run once to authorize Mail, Drive and Docs services. Does NOT start the 48-hour clock. */
function authorizeServices() {
  MailApp.getRemainingDailyQuota();
  DriveApp.getRootFolder().getName();
  DocumentApp.create('Authorization check - delete me').getId();
  const files = DriveApp.getFilesByName('Authorization check - delete me');
  while (files.hasNext()) files.next().setTrashed(true);
  Logger.log('Authorization completed. The nomination window has NOT started.');
}

/** Run exactly once at the moment nominations should open. */
function startNomination() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('NOMINATION_START')) {
    throw new Error('تم تسجيل وقت بداية سابق. لن يتم إعادة ضبط مدة الترشيح تلقائياً.');
  }
  const now = Date.now();
  const end = now + SETTINGS.durationHours * 60 * 60 * 1000;
  props.setProperties({
    NOMINATION_START: String(now),
    NOMINATION_END: String(end),
    NOMINATION_ENABLED: 'true'
  });

  // Best-effort trigger; the website also checks the fixed end timestamp.
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'closeNomination') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('closeNomination').timeBased().after(SETTINGS.durationHours * 60 * 60 * 1000).create();
  Logger.log('Opened. Ends at: ' + new Date(end));
}

function closeNomination() {
  PropertiesService.getScriptProperties().setProperty('NOMINATION_ENABLED', 'false');
}

function doGet(e) {
  const action = e && e.parameter ? e.parameter.action : '';
  if (action === 'status') {
    const result = getNominationStatus_();
    const callback = e.parameter.callback;
    if (callback && /^[A-Za-z_$][0-9A-Za-z_$]*$/.test(callback)) {
      return ContentService.createTextOutput(callback + '(' + JSON.stringify(result) + ');')
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return HtmlService.createHtmlOutput('ALMSA nomination endpoint is active.');
}

function doPost(e) {
  let result;
  try {
    const raw = e && e.parameter ? e.parameter.payload : '';
    if (!raw) throw new Error('لم تصل بيانات الطلب. حاول مرة أخرى.');
    result = saveAndEmailApplication_(JSON.parse(raw));
  } catch (error) {
    result = { success: false, message: error && error.message ? error.message : 'حدث خطأ أثناء معالجة الطلب.' };
  }

  const html = '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
    '<script>' +
    'parent.postMessage(' + JSON.stringify({
      type: 'NOMINATION_RESULT',
      success: !!result.success,
      applicationId: result.applicationId || '',
      message: result.message || ''
    }).replace(/</g, '\\u003c') + ',"*");' +
    '</script><p>تمت معالجة الطلب. يمكنك العودة إلى صفحة الترشيح.</p></body></html>';

  return HtmlService.createHtmlOutput(html)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function saveAndEmailApplication_(data) {
  const status = getNominationStatus_();
  if (!status.open) throw new Error('باب الترشيح مغلق حالياً.');

  if (data.website) throw new Error('تعذر قبول الطلب.');
  const required = ['fullName','studentId','level','phone','secretariat','motivation','ideas'];
  required.forEach(key => {
    if (!String(data[key] || '').trim()) throw new Error('يرجى إكمال جميع الحقول المطلوبة.');
  });

  const allowed = ['الأمانة المالية','الأمانة الثقافية','أمانة العلاقات الخارجية'];
  if (!allowed.includes(data.secretariat)) throw new Error('الأمانة المختارة غير صحيحة.');
  if (data.declaration !== true && data.declaration !== 'true') throw new Error('يجب الموافقة على الإقرار.');

  const mime = String(data.imageMimeType || '');
  if (!['image/jpeg','image/png'].includes(mime)) throw new Error('الصورة يجب أن تكون JPG أو PNG.');
  const bytes = Utilities.base64Decode(String(data.imageBase64 || ''));
  if (!bytes.length || bytes.length > SETTINGS.maxImageBytes) throw new Error('الصورة فارغة أو تتجاوز 1.5 ميجابايت.');

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const studentKey = 'STUDENT_' + Utilities.base64EncodeWebSafe(String(data.studentId).trim()).slice(0, 100);
    if (props.getProperty(studentKey)) throw new Error('يوجد طلب سابق مسجل بهذا الرقم الجامعي.');

    const id = 'ALMSA-' + Utilities.formatDate(new Date(), SETTINGS.timezone, 'yyMMdd-HHmmss') +
      '-' + Math.floor(1000 + Math.random() * 9000);
    const extension = mime === 'image/png' ? 'png' : 'jpg';
    const imageBlob = Utilities.newBlob(bytes, mime, id + '-portrait.' + extension);
    const pdfBlob = createPdf_(data, id, imageBlob).setName(id + '-nomination.pdf');

    const subject = 'طلب ترشيح جديد - ' + data.secretariat + ' - ' + id;
    const body = [
      'تم استلام طلب ترشيح جديد.',
      '',
      'رقم الطلب: ' + id,
      'الاسم: ' + data.fullName,
      'الرقم الجامعي: ' + data.studentId,
      'المستوى: ' + data.level,
      'الهاتف: ' + data.phone,
      'البريد: ' + (data.applicantEmail || 'غير مذكور'),
      'الأمانة: ' + data.secretariat,
      '',
      'مرفق ملف PDF وصورة المتقدم.',
      SETTINGS.organization
    ].join('\n');

    MailApp.sendEmail({
      to: SETTINGS.recipient,
      subject: subject,
      body: body,
      attachments: [pdfBlob, imageBlob],
      name: SETTINGS.organization
    });

    props.setProperty(studentKey, id);
    return { success: true, applicationId: id, message: 'تم استلام الطلب بنجاح.' };
  } finally {
    lock.releaseLock();
  }
}

function createPdf_(data, applicationId, imageBlob) {
  const doc = DocumentApp.create(applicationId + ' - استمارة ترشيح');
  const body = doc.getBody();
  body.setMarginTop(38).setMarginBottom(38).setMarginLeft(45).setMarginRight(45);

  const heading = body.appendParagraph(SETTINGS.organization);
  heading.setHeading(DocumentApp.ParagraphHeading.HEADING1);
  heading.setAlignment(DocumentApp.HorizontalAlignment.CENTER);

  const subheading = body.appendParagraph('استمارة الترشيح للأمانات');
  subheading.setHeading(DocumentApp.ParagraphHeading.HEADING2);
  subheading.setAlignment(DocumentApp.HorizontalAlignment.CENTER);

  const number = body.appendParagraph('رقم الطلب: ' + applicationId);
  number.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  body.appendHorizontalRule();

  const photoParagraph = body.appendParagraph('');
  photoParagraph.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  const photo = photoParagraph.appendInlineImage(imageBlob);
  photo.setWidth(112).setHeight(112);

  const fields = [
    ['الاسم الرباعي', data.fullName],
    ['الرقم الجامعي', data.studentId],
    ['المستوى الدراسي', data.level],
    ['رقم الهاتف / واتساب', data.phone],
    ['البريد الإلكتروني', data.applicantEmail || 'غير مذكور'],
    ['الأمانة المراد الترشح لها', data.secretariat],
    ['أسباب الترشح', data.motivation],
    ['الخبرات والمشاركات السابقة', data.experience || 'لم يذكر'],
    ['الأفكار والمبادرات المقترحة', data.ideas],
    ['الإقرار', 'أقر بصحة البيانات المقدمة.']
  ];

  fields.forEach(field => {
    const label = body.appendParagraph(field[0]);
    label.setBold(true);
    label.setAlignment(DocumentApp.HorizontalAlignment.RIGHT);
    label.setSpacingBefore(9);
    const value = body.appendParagraph(String(field[1]));
    value.setAlignment(DocumentApp.HorizontalAlignment.RIGHT);
  });

  const date = body.appendParagraph('تاريخ الاستلام: ' +
    Utilities.formatDate(new Date(), SETTINGS.timezone, 'yyyy/MM/dd HH:mm'));
  date.setAlignment(DocumentApp.HorizontalAlignment.RIGHT);
  const footer = body.appendParagraph(SETTINGS.organization);
  footer.setAlignment(DocumentApp.HorizontalAlignment.CENTER);

  doc.saveAndClose();
  const pdf = DriveApp.getFileById(doc.getId()).getAs(MimeType.PDF);
  DriveApp.getFileById(doc.getId()).setTrashed(true);
  return pdf;
}

function getNominationStatus_() {
  const props = PropertiesService.getScriptProperties();
  const start = Number(props.getProperty('NOMINATION_START') || 0);
  const end = Number(props.getProperty('NOMINATION_END') || 0);
  const enabled = props.getProperty('NOMINATION_ENABLED') === 'true';
  const open = enabled && start > 0 && end > Date.now();
  return { open: open, startTime: start, endTime: end, remainingMs: Math.max(0, end - Date.now()) };
}