'use strict';

const form = document.getElementById('nominationForm');
const fileInput = document.getElementById('portrait');
const preview = document.getElementById('preview');
const statusBox = document.getElementById('status');
const sendButton = document.getElementById('sendButton');
const submitFrame = document.getElementById('submitFrame');
let pending = false;
let nominationTimeout = null;

function message(text, type) {
  if (!statusBox) return;
  statusBox.textContent = text;
  statusBox.className = 'status' + (type ? ' ' + type : '');
}

function configured() {
  return typeof APP_CONFIG !== 'undefined' &&
    APP_CONFIG.SCRIPT_URL &&
    APP_CONFIG.SCRIPT_URL.indexOf('PASTE_WEB_APP_EXEC_URL_HERE') === -1;
}

function setButton(text, disabled) {
  if (!sendButton) return;
  sendButton.textContent = text;
  sendButton.disabled = !!disabled;
}

function checkStatus() {
  if (!configured()) {
    message('الموقع غير مرتبط بخدمة استقبال الطلبات حالياً.', 'error');
    setButton('إرسال طلب الترشيح', true);
    return;
  }

  const callbackName = 'nominationStatusCallback';
  window[callbackName] = function(result) {
    if (result && result.open) {
      const end = new Date(Number(result.endTime));
      message('باب الترشيح مفتوح حالياً. آخر موعد للتقديم: ' + end.toLocaleString('ar-SD') + '.');
      setButton('إرسال طلب الترشيح ←', false);
    } else {
      message('باب الترشيح مغلق حالياً.', 'error');
      setButton('إرسال طلب الترشيح ←', true);
    }
    delete window[callbackName];
  };

  const script = document.createElement('script');
  script.src = APP_CONFIG.SCRIPT_URL + '?action=status&callback=' + callbackName;
  script.onerror = function() {
    message('تعذر الاتصال بخدمة التقديم. يرجى تحديث الصفحة والمحاولة لاحقاً.', 'error');
    setButton('إرسال طلب الترشيح ←', true);
    delete window[callbackName];
  };
  document.body.appendChild(script);
}

if (fileInput) {
  fileInput.addEventListener('change', function() {
    if (preview) {
      preview.innerHTML = '';
      preview.textContent = 'ستظهر معاينة الصورة هنا';
    }

    const file = fileInput.files && fileInput.files[0];
    if (!file) return;

    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      fileInput.value = '';
      message('الصورة يجب أن تكون بصيغة JPG أو PNG.', 'error');
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      fileInput.value = '';
      message('حجم الصورة يتجاوز 1.5 ميجابايت. اختر صورة أصغر.', 'error');
      return;
    }

    if (preview) {
      preview.innerHTML = '';
      const img = document.createElement('img');
      img.src = URL.createObjectURL(file);
      img.alt = 'معاينة الصورة';
      const name = document.createElement('span');
      name.textContent = file.name;
      preview.append(img, name);
    }
  });
}

function toBase64(file) {
  return new Promise(function(resolve, reject) {
    const reader = new FileReader();
    reader.onload = function() {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      if (comma < 0 || !result.slice(comma + 1)) {
        reject(new Error('لم نتمكن من قراءة بيانات الصورة. اختر الصورة مرة أخرى.'));
        return;
      }
      resolve(result.slice(comma + 1));
    };
    reader.onerror = function() {
      reject(new Error('تعذرت قراءة الصورة من الهاتف. جرّب صورة JPG أو PNG أخرى.'));
    };
    reader.onabort = function() {
      reject(new Error('تم إلغاء قراءة الصورة قبل اكتمالها.'));
    };
    try {
      reader.readAsDataURL(file);
    } catch (error) {
      reject(error);
    }
  });
}

function fieldValue(name) {
  const field = form.querySelector('[name="' + name + '"]');
  return field ? String(field.value || '').trim() : '';
}

if (form) {
  form.addEventListener('submit', async function(event) {
    event.preventDefault();
    if (pending) return;

    if (!form.reportValidity()) return;
    if (!configured()) {
      message('لم يتم ربط خدمة استقبال الطلبات بعد.', 'error');
      return;
    }

    const websiteField = form.querySelector('[name="website"]');
    if (websiteField && websiteField.value) return;

    const image = fileInput && fileInput.files ? fileInput.files[0] : null;
    if (!image) {
      message('يرجى إرفاق صورة شخصية واحدة.', 'error');
      return;
    }
    if (!['image/jpeg', 'image/png'].includes(image.type)) {
      message('الصورة يجب أن تكون بصيغة JPG أو PNG.', 'error');
      return;
    }
    if (image.size > 1.5 * 1024 * 1024) {
      message('حجم الصورة أكبر من المسموح (1.5 ميجابايت).', 'error');
      return;
    }
    if (!submitFrame) {
      message('تعذر تجهيز نافذة إرسال الطلب. يرجى تحديث الصفحة.', 'error');
      return;
    }

    pending = true;
    setButton('جارٍ إرسال الطلب...', true);
    message('جارٍ تجهيز الطلب وإرساله. يرجى عدم إغلاق الصفحة.');

    let postForm = null;
    try {
      const payload = {
        fullName: fieldValue('fullName'),
        studentId: fieldValue('studentId'),
        level: fieldValue('level'),
        phone: fieldValue('phone'),
        applicantEmail: fieldValue('applicantEmail'),
        secretariat: fieldValue('secretariat'),
        motivation: fieldValue('motivation'),
        experience: fieldValue('experience'),
        ideas: fieldValue('ideas'),
        declaration: !!form.querySelector('[name="declaration"]')?.checked,
        imageBase64: await toBase64(image),
        imageName: image.name || 'portrait',
        imageMimeType: image.type,
        website: ''
      };

      postForm = document.createElement('form');
      postForm.method = 'POST';
      postForm.action = APP_CONFIG.SCRIPT_URL;
      postForm.target = 'submitFrame';
      postForm.acceptCharset = 'UTF-8';
      postForm.style.display = 'none';

      const payloadField = document.createElement('input');
      payloadField.type = 'hidden';
      payloadField.name = 'payload';
      payloadField.value = JSON.stringify(payload);
      postForm.appendChild(payloadField);
      document.body.appendChild(postForm);

      window.clearTimeout(nominationTimeout);
      nominationTimeout = window.setTimeout(function() {
        if (!pending) return;
        pending = false;
        setButton('إعادة المحاولة بعد التحقق', false);
        message('لم يصل تأكيد الإرسال. افحص بريد إدارة الرابطة قبل إعادة المحاولة حتى لا يتكرر الطلب.', 'error');
      }, 60000);

      postForm.submit();
      window.setTimeout(function() {
        if (postForm && postForm.parentNode) postForm.parentNode.removeChild(postForm);
      }, 5000);
    } catch (error) {
      pending = false;
      window.clearTimeout(nominationTimeout);
      setButton('إرسال طلب الترشيح ←', false);
      const detail = error && error.message ? error.message : String(error);
      message('تعذر تجهيز الطلب: ' + detail, 'error');
      console.error('ALMSA submission preparation error:', error);
      if (postForm && postForm.parentNode) postForm.parentNode.removeChild(postForm);
    }
  });
}

window.addEventListener('message', function(event) {
  if (!event.data || event.data.type !== 'NOMINATION_RESULT') return;
  window.clearTimeout(nominationTimeout);
  pending = false;

  if (event.data.success) {
    message('تم استلام طلبك بنجاح. رقم الطلب: ' + event.data.applicationId, 'success');
    if (form) form.reset();
    if (preview) {
      preview.innerHTML = '';
      preview.textContent = 'ستظهر معاينة الصورة هنا';
    }
    setButton('تم إرسال الطلب', true);
  } else {
    message(event.data.message || 'تعذر استلام الطلب. يرجى مراجعة البيانات والمحاولة.', 'error');
    setButton('إرسال طلب الترشيح ←', false);
  }
});

checkStatus();
