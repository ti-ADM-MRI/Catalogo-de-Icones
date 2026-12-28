/**
 * Roteador principal do WebApp
 * - ?page=docs -> abre a documentação do catálogo
 * - padrão     -> abre a galeria de ícones
 */
function doGet(e) {
  const page = (e && e.parameter && e.parameter.page) ? String(e.parameter.page).toLowerCase() : 'index';
  const templateName = (page === 'docs' || page === 'documentacao')
    ? 'documentacaoCatalogoIcones'
    : 'catalogoIcones';

  const template = HtmlService.createTemplateFromFile(templateName);
  template.appTitle = CONFIG.APP_TITLE;
  template.appSubtitle = CONFIG.APP_SUBTITLE;

  return template.evaluate()
    .setTitle(CONFIG.APP_TITLE + ' | Estande SBB')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * Helper para incluir arquivos HTML/CSS/JS modulares
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Retorna a lista completa de ícones, pastas e grupos de duplicatas
 */
function getCatalogoData(forceRefresh) {
  const cache = CacheService.getScriptCache();
  if (!forceRefresh) {
    const cached = cache.get(CONFIG.CACHE_KEY);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch (err) {
        // Recarrega do Drive se o cache estiver inválido
      }
    }
  }

  const rootFolder = DriveApp.getFolderById(CONFIG.ROOT_FOLDER_ID);
  const items = [];
  const foldersSet = {};

  scanFolderRecursive_(rootFolder, '', items, foldersSet);

  items.sort(function (a, b) {
    const folderCmp = a.folder.localeCompare(b.folder, 'pt-BR', { numeric: true });
    if (folderCmp !== 0) return folderCmp;
    return a.name.localeCompare(b.name, 'pt-BR', { numeric: true });
  });

  const dupSummary = aplicarGruposDuplicatas_(items);

  let totalBytes = 0;
  items.forEach(function (item, idx) {
    item.code = '#' + String(idx + 1).padStart(2, '0');
    totalBytes += item.sizeBytes;
  });

  const folders = Object.keys(foldersSet).sort(function (a, b) {
    return a.localeCompare(b, 'pt-BR', { numeric: true });
  }).map(function (folderName) {
    return {
      name: folderName,
      count: foldersSet[folderName]
    };
  });

  const payload = {
    updatedAt: Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm'),
    totalIcons: items.length,
    totalBytes: totalBytes,
    totalSizeFormatted: formatBytes_(totalBytes),
    duplicateGroups: dupSummary.groupCount,
    duplicateItems: dupSummary.duplicateCount,
    folders: folders,
    items: items
  };

  try {
    const json = JSON.stringify(payload);
    if (json.length < 95000) {
      cache.put(CONFIG.CACHE_KEY, json, CONFIG.CACHE_TTL_SECONDS);
    }
  } catch (err) {
    // Ignora se exceder o limite do CacheService
  }

  return payload;
}

/**
 * Varre recursivamente as pastas de ícones ignorando as pastas configuradas
 */
function scanFolderRecursive_(folder, relativePath, items, foldersSet) {
  const folderName = folder.getName().trim();
  const normalizedName = folderName.toLowerCase();

  if (relativePath !== '' && CONFIG.IGNORED_FOLDERS.indexOf(normalizedName) !== -1) {
    return;
  }

  const currentLabel = relativePath === '' ? 'Raiz (BD_ICONES)' : relativePath;

  const files = folder.getFiles();
  while (files.hasNext()) {
    const file = files.next();
    const mime = file.getMimeType();
    if (CONFIG.SUPPORTED_MIME_TYPES.indexOf(mime) === -1) continue;

    const id = file.getId();
    const name = file.getName();
    const sizeBytes = file.getSize();
    const resolutionMatch = name.match(/(\d{3,5}x\d{3,5})/i);
    const resolution = resolutionMatch ? resolutionMatch[1].toLowerCase() : 'Original';
    const sha256 = CONFIG.ENABLE_HASH_DEDUP ? calcularHashArquivo_(file, sizeBytes) : '';
    const updatedAt = Utilities.formatDate(file.getLastUpdated(), Session.getScriptTimeZone() || 'America/Sao_Paulo', 'dd/MM/yyyy');

    items.push({
      id: id,
      name: name,
      folder: currentLabel,
      mimeType: mime,
      sizeBytes: sizeBytes,
      sizeFormatted: formatBytes_(sizeBytes),
      resolution: resolution,
      sha256: sha256,
      isDuplicate: false,
      isOriginal: false,
      dupGroup: '',
      dupCount: 1,
      originalId: id,
      originalName: name,
      originalFolder: currentLabel,
      thumbUrl: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w480',
      previewUrl: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1600',
      downloadUrl: 'https://drive.google.com/uc?export=download&id=' + id,
      viewUrl: 'https://drive.google.com/file/d/' + id + '/view?usp=sharing',
      updatedAt: updatedAt
    });

    foldersSet[currentLabel] = (foldersSet[currentLabel] || 0) + 1;
  }

  const subFolders = folder.getFolders();
  while (subFolders.hasNext()) {
    const sub = subFolders.next();
    const subName = sub.getName().trim();
    if (CONFIG.IGNORED_FOLDERS.indexOf(subName.toLowerCase()) !== -1) continue;
    const nextPath = relativePath === '' ? subName : (relativePath + ' / ' + subName);
    scanFolderRecursive_(sub, nextPath, items, foldersSet);
  }
}

/**
 * Move o ícone selecionado para a Lixeira do Google Drive (recuperável)
 */
function moverIconeParaLixeira(fileId) {
  if (!fileId) {
    throw new Error('ID do arquivo não informado.');
  }

  if (CONFIG.ADMIN_EMAILS && CONFIG.ADMIN_EMAILS.length > 0) {
    const activeEmail = (Session.getActiveUser().getEmail() || '').toLowerCase();
    const allowed = CONFIG.ADMIN_EMAILS.map(function (e) { return String(e).toLowerCase().trim(); });
    if (!activeEmail || allowed.indexOf(activeEmail) === -1) {
      throw new Error('Permissão negada para mover arquivos para a lixeira.');
    }
  }

  const file = DriveApp.getFileById(String(fileId));
  const fileName = file.getName();
  file.setTrashed(true);

  CacheService.getScriptCache().remove(CONFIG.CACHE_KEY);

  return {
    ok: true,
    id: fileId,
    name: fileName,
    message: '"' + fileName + '" foi movido para a Lixeira do Drive.'
  };
}

/**
 * Envia e-mail leve e rápido com o link direto de download
 */
function enviarIconePorEmail(payload) {
  if (!payload || !payload.to) {
    throw new Error('Informe um e-mail de destinatário válido.');
  }

  const email = String(payload.to).trim();
  const iconName = String(payload.name || 'Ícone 3D');
  const folderName = String(payload.folder || 'Catálogo SBB');
  const resolution = String(payload.resolution || 'Original');
  const sizeFormatted = String(payload.sizeFormatted || '');
  const downloadUrl = String(payload.downloadUrl || '');
  const viewUrl = String(payload.viewUrl || '');
  const message = String(payload.message || '').trim();

  const subject = CONFIG.EMAIL_SUBJECT_PREFIX + iconName;

  const htmlBody = [
    '<div style="font-family: Arial, Helvetica, sans-serif; color: #1f2937; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 10px; overflow: hidden;">',
    '  <div style="background: #002B5E; color: #ffffff; padding: 18px 24px;">',
    '    <h2 style="margin: 0; font-size: 18px;">' + escapeHtml_(CONFIG.APP_TITLE) + '</h2>',
    '    <p style="margin: 4px 0 0; font-size: 13px; color: #d1d5db;">Compartilhamento de ícone via link direto</p>',
    '  </div>',
    '  <div style="padding: 20px 24px; background: #FCF8F2;">',
    '    <p style="margin: 0 0 12px; font-size: 14px;">Olá! Um ícone foi compartilhado com você:</p>',
    '    <table style="width: 100%; border-collapse: collapse; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 8px; margin-bottom: 16px;">',
    '      <tr><td style="padding: 8px 12px; font-weight: bold; width: 120px; color: #002B5E;">Arquivo</td><td style="padding: 8px 12px;">' + escapeHtml_(iconName) + '</td></tr>',
    '      <tr><td style="padding: 8px 12px; font-weight: bold; color: #002B5E;">Coleção</td><td style="padding: 8px 12px;">' + escapeHtml_(folderName) + '</td></tr>',
    '      <tr><td style="padding: 8px 12px; font-weight: bold; color: #002B5E;">Resolução</td><td style="padding: 8px 12px;">' + escapeHtml_(resolution) + (sizeFormatted ? ' (' + escapeHtml_(sizeFormatted) + ')' : '') + '</td></tr>',
    '    </table>',
    (message ? '<div style="background: #F4F5F7; border-left: 4px solid #C69C6D; padding: 10px 14px; margin-bottom: 16px; font-size: 13px;"><strong>Mensagem:</strong><br>' + escapeHtml_(message).replace(/\n/g, '<br>') + '</div>' : ''),
    '    <div style="text-align: center; margin: 22px 0 8px;">',
    '      <a href="' + downloadUrl + '" style="display: inline-block; background: #002B5E; color: #ffffff; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-weight: bold; margin-right: 8px;">Baixar ícone</a>',
    '      <a href="' + viewUrl + '" style="display: inline-block; background: #C69C6D; color: #ffffff; text-decoration: none; padding: 11px 18px; border-radius: 6px; font-weight: bold;">Visualizar no Drive</a>',
    '    </div>',
    '  </div>',
    '</div>'
  ].join('');

  MailApp.sendEmail({
    to: email,
    subject: subject,
    htmlBody: htmlBody,
    body: 'Ícone compartilhado: ' + iconName + '\nDownload direto: ' + downloadUrl + '\nVisualizar: ' + viewUrl + (message ? '\n\nMensagem: ' + message : '')
  });

  return { ok: true, message: 'E-mail enviado com sucesso para ' + email + '.' };
}

function calcularHashArquivo_(file, sizeBytes) {
  if (!sizeBytes || sizeBytes > CONFIG.MAX_HASH_BYTES) return '';
  try {
    const bytes = file.getBlob().getBytes();
    const digest = Utilities.computeDigest(CONFIG.HASH_ALGORITHM, bytes);
    return bytesToHex_(digest);
  } catch (err) {
    return '';
  }
}

function bytesToHex_(digest) {
  return digest.map(function (b) {
    const v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function aplicarGruposDuplicatas_(items) {
  const buckets = {};
  const useHash = Boolean(CONFIG.ENABLE_HASH_DEDUP);

  items.forEach(function (item) {
    let key = '';
    if (useHash && item.sha256) {
      key = 'HASH:' + item.sha256;
    } else if (!useHash) {
      // Comparação leve por nome (sem sufixos de cópia) + tamanho em bytes
      const baseName = String(item.name || '')
        .toLowerCase()
        .replace(/\s*\(\d+\)\s*(?=\.[^.]+$)/g, '')
        .replace(/\s*-\s*(c[oó]pia|copy)\s*(?=\.[^.]+$)/gi, '')
        .trim();
      if (baseName && item.sizeBytes) {
        key = 'META:' + baseName + '|' + item.sizeBytes;
      }
    }

    if (!key) return;
    if (!buckets[key]) buckets[key] = [];
    buckets[key].push(item);
  });

  let groupSeq = 0;
  let duplicateCount = 0;

  Object.keys(buckets).forEach(function (key) {
    const group = buckets[key];
    if (group.length < 2) return;

    groupSeq += 1;
    const isExactHash = key.indexOf('HASH:') === 0;
    const groupCode = (isExactHash ? CONFIG.DUP_GROUP_PREFIX : 'NOME-') + String(groupSeq).padStart(2, '0');

    group.sort(function (a, b) {
      const d = String(a.updatedAt).localeCompare(String(b.updatedAt));
      if (d !== 0) return d;
      return a.name.localeCompare(b.name, 'pt-BR', { numeric: true });
    });

    const original = group[0];
    group.forEach(function (item, idx) {
      item.dupGroup = groupCode;
      item.dupCount = group.length;
      item.dupMode = isExactHash ? 'hash' : 'meta';
      item.originalId = original.id;
      item.originalName = original.name;
      item.originalFolder = original.folder;
      item.isOriginal = idx === 0;
      item.isDuplicate = idx > 0;
      if (idx > 0) duplicateCount += 1;
    });
  });

  return { groupCount: groupSeq, duplicateCount: duplicateCount };
}

function formatBytes_(bytes) {
  if (!bytes || bytes <= 0) return '0 KB';
  const kb = bytes / 1024;
  if (kb < 1024) return kb.toFixed(1).replace('.', ',') + ' KB';
  const mb = kb / 1024;
  return mb.toFixed(2).replace('.', ',') + ' MB';
}

function escapeHtml_(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
