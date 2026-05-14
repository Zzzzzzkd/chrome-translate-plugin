// options/options.js — 设置页面逻辑

(async function () {
  'use strict';

  // ========== 加载设置 ==========

  const response = await chrome.runtime.sendMessage({ action: 'getSettings' });
  const settings = response?.data || {};

  // 填充表单
  document.getElementById('baseUrl').value = settings.api?.baseUrl || '';
  document.getElementById('apiKey').value = settings.api?.apiKey || '';
  document.getElementById('model').value = settings.api?.model || '';
  document.getElementById('maxTokens').value = settings.api?.maxTokens || 1024;
  document.getElementById('temperature').value = settings.api?.temperature || 0.3;
  document.getElementById('showIcon').checked = settings.behavior?.showIcon !== false;
  document.getElementById('autoTranslate').checked = settings.behavior?.autoTranslate || false;
  document.getElementById('autoSync').checked = settings.drive?.autoSync || false;

  // ========== 保存设置 ==========

  document.getElementById('saveBtn').addEventListener('click', async () => {
    const newSettings = {
      api: {
        baseUrl: document.getElementById('baseUrl').value.trim().replace(/\/$/, ''),
        apiKey: document.getElementById('apiKey').value.trim(),
        model: document.getElementById('model').value.trim(),
        maxTokens: parseInt(document.getElementById('maxTokens').value) || 1024,
        temperature: parseFloat(document.getElementById('temperature').value) || 0.3
      },
      behavior: {
        showIcon: document.getElementById('showIcon').checked,
        autoTranslate: document.getElementById('autoTranslate').checked
      },
      drive: {
        lastSyncAt: settings.drive?.lastSyncAt || null,
        autoSync: document.getElementById('autoSync').checked
      }
    };

    await chrome.runtime.sendMessage({ action: 'saveSettings', settings: newSettings });
    showMsg('saveMsg', '设置已保存', 'success');
  });

  // ========== 测试连接 ==========

  document.getElementById('testBtn').addEventListener('click', async () => {
    const testBtn = document.getElementById('testBtn');
    const testResult = document.getElementById('testResult');
    testBtn.disabled = true;
    testResult.textContent = '测试中...';
    testResult.className = 'test-result';

    // 先临时保存当前配置
    const tempSettings = {
      api: {
        baseUrl: document.getElementById('baseUrl').value.trim().replace(/\/$/, ''),
        apiKey: document.getElementById('apiKey').value.trim(),
        model: document.getElementById('model').value.trim(),
        maxTokens: parseInt(document.getElementById('maxTokens').value) || 1024,
        temperature: parseFloat(document.getElementById('temperature').value) || 0.3
      },
      behavior: settings.behavior || {},
      drive: settings.drive || {}
    };
    await chrome.runtime.sendMessage({ action: 'saveSettings', settings: tempSettings });

    try {
      const res = await chrome.runtime.sendMessage({ action: 'testConnection' });
      if (res.success) {
        testResult.textContent = '连接成功!';
        testResult.className = 'test-result success';
      } else {
        testResult.textContent = res.error || '连接失败';
        testResult.className = 'test-result error';
      }
    } catch (err) {
      testResult.textContent = err.message;
      testResult.className = 'test-result error';
    }
    testBtn.disabled = false;
  });

  // ========== 导出数据 ==========

  document.getElementById('exportBtn').addEventListener('click', async () => {
    try {
      const res = await chrome.runtime.sendMessage({ action: 'exportData' });
      if (res.success) {
        const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `translator-backup-${new Date().toISOString().slice(0,10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showMsg('dataMsg', '导出成功', 'success');
      }
    } catch (err) {
      showMsg('dataMsg', '导出失败: ' + err.message, 'error');
    }
  });

  // ========== 导入数据 ==========

  document.getElementById('importBtn').addEventListener('click', () => {
    document.getElementById('importFile').click();
  });

  document.getElementById('importFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      const data = JSON.parse(text);
      await chrome.runtime.sendMessage({ action: 'importData', data });
      showMsg('dataMsg', '导入成功', 'success');
    } catch (err) {
      showMsg('dataMsg', '导入失败: ' + err.message, 'error');
    }
    e.target.value = '';
  });

  // ========== 清空数据 ==========

  document.getElementById('clearBtn').addEventListener('click', async () => {
    if (!confirm('确定要清空所有翻译记录吗？此操作不可恢复！')) return;
    if (!confirm('再次确认：清空后数据将无法恢复，是否继续？')) return;

    await chrome.storage.local.remove(['history_index', 'mastered_log']);
    // 清除所有分片
    const all = await chrome.storage.local.get(null);
    const shardKeys = Object.keys(all).filter(k => k.startsWith('history_') && k !== 'history_index');
    if (shardKeys.length > 0) {
      await chrome.storage.local.remove(shardKeys);
    }
    showMsg('dataMsg', '数据已清空', 'success');
  });

  // ========== Google Drive ==========

  document.getElementById('driveBackupBtn').addEventListener('click', async () => {
    showMsg('driveMsg', '备份中...', '');
    try {
      const token = await getAuthToken();
      const res = await chrome.runtime.sendMessage({ action: 'exportData' });
      if (!res.success) throw new Error('获取数据失败');

      await uploadToDrive(token, res.data);
      showMsg('driveMsg', '备份成功!', 'success');

      // 更新最后同步时间
      const settingsRes = await chrome.runtime.sendMessage({ action: 'getSettings' });
      const s = settingsRes.data || {};
      s.drive = s.drive || {};
      s.drive.lastSyncAt = Date.now();
      await chrome.runtime.sendMessage({ action: 'saveSettings', settings: s });
    } catch (err) {
      showMsg('driveMsg', '备份失败: ' + err.message, 'error');
    }
  });

  document.getElementById('driveRestoreBtn').addEventListener('click', async () => {
    showMsg('driveMsg', '恢复中...', '');
    try {
      const token = await getAuthToken();
      const data = await downloadFromDrive(token);
      if (!data) {
        showMsg('driveMsg', 'Drive 中没有找到备份文件', 'error');
        return;
      }
      await chrome.runtime.sendMessage({ action: 'importData', data });
      showMsg('driveMsg', '恢复成功!', 'success');
    } catch (err) {
      showMsg('driveMsg', '恢复失败: ' + err.message, 'error');
    }
  });

  // ========== Drive 工具函数 ==========

  async function getAuthToken() {
    return new Promise((resolve, reject) => {
      chrome.identity.getAuthToken({ interactive: true }, (token) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(token);
        }
      });
    });
  }

  const DRIVE_FILE_NAME = 'translator-memory-backup.json';

  async function findDriveFile(token) {
    const query = encodeURIComponent(`name='${DRIVE_FILE_NAME}' and trashed=false`);
    const resp = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive&fields=files(id,name,modifiedTime)`,
      { headers: { 'Authorization': `Bearer ${token}` } }
    );
    if (!resp.ok) throw new Error('Drive API 请求失败');
    const data = await resp.json();
    return data.files?.[0] || null;
  }

  async function uploadToDrive(token, data) {
    const content = JSON.stringify(data);
    const existingFile = await findDriveFile(token);

    if (existingFile) {
      // 更新现有文件
      await fetch(
        `https://www.googleapis.com/upload/drive/v3/files/${existingFile.id}?uploadType=media`,
        {
          method: 'PATCH',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: content
        }
      );
    } else {
      // 创建新文件
      const metadata = { name: DRIVE_FILE_NAME, mimeType: 'application/json' };
      const form = new FormData();
      form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
      form.append('file', new Blob([content], { type: 'application/json' }));

      await fetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
        {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}` },
          body: form
        }
      );
    }
  }

  async function downloadFromDrive(token) {
    const file = await findDriveFile(token);
    if (!file) return null;

    const resp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`,
      { headers: { 'Authorization': `Bearer ${token}` } }
    );
    if (!resp.ok) throw new Error('下载备份文件失败');
    return await resp.json();
  }

  // ========== 工具 ==========

  function showMsg(elId, text, type) {
    const el = document.getElementById(elId);
    el.textContent = text;
    el.className = 'test-result' + (type ? ' ' + type : '');
  }
})();
