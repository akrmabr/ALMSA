const form = document.getElementById('nominationForm');
const fileInput = document.getElementById('portrait');
const preview = document.getElementById('preview');
const statusBox = document.getElementById('status');
const sendButton = document.getElementById('sendButton');
let pending = false;

function message(text, type) {
  statusBox.textContent = text;
  statusBox.className = 'status' + (type ? ' ' + type : '');
}

function configured() {
  return APP_CONFIG.SCRIPT_URL &&
    APP_CONFIG.SCRIPT_URL.indexOf('PASTE_WEB_APP_EXEC_URL_HERE') === -1;
}

function checkStatus() {
  if (!configured()) {
    message('الموقع جاهز، وبانتظار ربط رابط خدمة استقبال الطلبات.', 'error');
    sendButton.disabled = true;
    return;
  }
  const callbackName = 'nominationStatusCallback';
  window[callbackName] = function(result) {
    if (result && result.open) {
      const end = new Date(result.endTime);
      message('باب الترشيح مفتوح حالياً. آخر موعد للتقديم: ' +
        end.toLocaleString('ar-SD') + '.');
      sendButton.disabled = false;
    } else {
      message('باب الترشيح مغلق حالياً.', 'error');
      sendButton.disabled = true;
    }
    delete window[callbackName];
  };
  const script = document.createElement('script');
  script.src = APP_CONFIG.SCRIPT_URL + '?action=status&callback=' + callbackName;
  script.onerror = function() {
    message('تعذر الاتصال بخدمة التقديم. يرجى المحاولة لاحقاً.', 'error');
    sendButton.disabled = true;
    delete window[callbackName];
  };
  document.body.appendChild(script);
}

fileInput.addEventListener('change', function() {
  preview.innerHTML = '';
  const file = fileInput.files[0];
  if (!file) { preview.textContent = 'ستظهر معاينة الصورة هنا'; return; }
  if (!['image/jpeg', 'image/png'].includes(file.type)) {
    fileInput.value = '';
    preview.textContent = 'ستظهر معاينة الصورة هنا';
    message('الصورة يجب أن تكون بصيغة JPG أو PNG.', 'error');
    return;
  }
  if (file.size > 1.5 * 1024 * 1024) {
    fileInput.value = '';
    preview.textContent = 'ستظهر معاينة الصورة هنا';
    message('حجم الصورة يتجاوز 1.5 ميجابايت. اختر صورة أصغر.', 'error');
    return;
  }
  const img = document.createElement('img');
  img.src = URL.createObjectURL(file);
  img.alt = 'معاينة الصورة';
  const name = document.createElement('span');
  name.textContent = file.name;
  preview.append(img, name);
});

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

form.addEventListener('submit', async function(event) {
  event.preventDefault();
  if (pending || !form.reportValidity()) return;
  if (!configured()) { message('لم يتم ربط خدمة استقبال الطلبات بعد.', 'error'); return; }
  if (form.elements.website.value) return; // honeypot
  const image = fileInput.files[0];
  if (!image) { message('يرجى إرفاق صورة شخصية واحدة.', 'error'); return; }
  if (image.size > 1.5 * 1024 * 1024) { message('حجم الصورة أكبر من المسموح.', 'error'); return; }

  pending = true;
  sendButton.disabled = true;
  sendButton.textContent = 'جارٍ إرسال الطلب...';
  message('جارٍ تجهيز الطلب وإرساله. يرجى عدم إغلاق الصفحة.');

  try {
    const payload = {};
    new FormData(form).forEach((value, key) => {
      if (key !== 'portrait' && key !== 'declaration' && key !== 'website') payload[key] = value;
    });
    payload.declaration = form.elements.declaration.checked;
    payload.imageBase64 = await toBase64(image);
    payload.imageName = image.name;
    payload.imageMimeType = image.type;
    payload.website = '';

    const frame = document.getElementById('submitFrame');
    frame.onload = function() {
      // Apps Script response posts a message to this page.
    };
    const postForm = document.createElement('form');
    postForm.method = 'POST';
    postForm.action = APP_CONFIG.SCRIPT_URL;
    postForm.target = 'submitFrame';
    postForm.style.display = 'none';
    const field = document.createElement('input');
    field.type = 'hidden';
    field.name = 'payload';
    field.value = JSON.stringify(payload);
    postForm.appendChild(field);
    document.body.appendChild(postForm);
    postForm.submit();
    setTimeout(() => postForm.remove(), 1500);

    window.nominationTimeout = setTimeout(() => {
      if (pending) {
        pending = false;
        sendButton.disabled = false;
        sendButton.textContent = 'إعادة المحاولة بعد التحقق';
        message('لم يصل تأكيد الإرسال. تحقق من بريد الإدارة قبل إعادة المحاولة لتجنب تكرار الطلب.', 'error');
      }
    }, 60000);
  } catch (error) {
    pending = false;
    sendButton.disabled = false;
    sendButton.textContent = 'إرسال طلب الترشيح ←';
    message('تعذر تجهيز الطلب. يرجى المحاولة مرة أخرى.', 'error');
  }
});

window.addEventListener('message', function(event) {
  if (!event.data || event.data.type !== 'NOMINATION_RESULT') return;
  clearTimeout(window.nominationTimeout);
  pending = false;
  if (event.data.success) {
    message('تم استلام طلبك بنجاح. رقم الطلب: ' + event.data.applicationId, 'success');
    form.reset();
    preview.textContent = 'ستظهر معاينة الصورة هنا';
    sendButton.textContent = 'تم إرسال الطلب';
    sendButton.disabled = true;
  } else {
    message(event.data.message || 'تعذر استلام الطلب. يرجى مراجعة البيانات والمحاولة.', 'error');
    sendButton.disabled = false;
    sendButton.textContent = 'إرسال طلب الترشيح ←';
  }
});

checkStatus();