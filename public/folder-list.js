(function () {
  'use strict';
  const mountColumns = ['host_path'];
  const shortcutColumns = ['menu_name', 'relative_path'];

  function csvValue(value) {
    const text = /^[\s]*[=+@-]|^'/.test(value) ? "'" + value : value;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function readRow(line, number) {
    const fields = [];
    let index = 0;
    while (index <= line.length) {
      let value = '';
      if (line[index] === '"') {
        index++;
        for (;;) {
          const end = line.indexOf('"', index);
          if (end === -1) throw Error('Unclosed quote on line ' + number + '.');
          value += line.slice(index, end);
          index = end + 1;
          if (line[index] !== '"') break;
          value += '"';
          index++;
        }
        if (index < line.length && line[index] !== ',') throw Error('Unexpected text after a quote on line ' + number + '.');
      } else {
        const end = line.indexOf(',', index);
        value = line.slice(index, end === -1 ? line.length : end);
        if (value.includes('"')) throw Error('Quote the entire field on line ' + number + '.');
        index = end === -1 ? line.length : end;
      }
      fields.push(/^'(?:'|\s*[=+@-])/.test(value) ? value.slice(1) : value);
      if (index === line.length) break;
      index++;
    }
    return fields;
  }

  function checkedRows(rows, mounts) {
    const limit = mounts ? 256 : 64;
    if ((mounts && !rows.length) || rows.length > limit) {
      throw Error(mounts ? 'Choose between 1 and 256 host folders.' : 'Choose up to 64 folder shortcuts.');
    }
    const seen = new Set();
    rows.forEach(function (row, index) {
      const line = index + 2;
      if (row.length !== (mounts ? 1 : 2) || row.some(value => /[\x00-\x1f\x7f]/.test(value))) throw Error('Invalid fields on line ' + line + '.');
      if (mounts) {
        const path = row[0];
        const windows = /^[a-z]:[\\/]|^\\\\[^\\]+\\[^\\]+/i.test(path);
        if (path.length > 4096 || (!windows && !path.startsWith('/'))) throw Error('Enter an absolute host path on line ' + line + '.');
        const key = windows ? path.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase() : path.replace(/\/+$/, '');
        if (seen.has(key)) throw Error('Duplicate host path on line ' + line + '.');
        seen.add(key);
      } else {
        const [name, path] = row;
        if (!name.trim() || name.length > 80 || path.length > 2048 || /^(?:\/|[a-z]:)|\\/i.test(path) ||
            (path && path.split('/').some(part => !part || part === '.' || part === '..'))) {
          throw Error('Check the menu name and relative folder on line ' + line + '.');
        }
      }
    });
    return rows;
  }

  function mount(actions, { kind, read, stage, resolveShortcuts }) {
    const mounts = kind === 'mounts';
    const columns = mounts ? mountColumns : shortcutColumns;
    const status = document.createElement('p');
    status.className = 'folder-transfer-status';
    status.setAttribute('role', 'status');
    function message(value, error) {
      status.textContent = value;
      status.classList.toggle('is-error', Boolean(error));
    }
    function button(label) {
      const control = document.createElement('button');
      control.type = 'button';
      control.className = 'settings-small-button';
      control.textContent = label;
      actions.appendChild(control);
      return control;
    }
    const download = button(mounts ? 'Export host folder CSV' : 'Export folder CSV');
    download.onclick = function () {
      try {
        const rows = read();
        if (rows.length) checkedRows(rows, mounts);
        const csv = [columns.join(','), ...rows.map(row => row.map(csvValue).join(','))].join('\r\n') + '\r\n';
        const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = mounts ? 'vidstream-host-folders.csv' : 'vidstream-folder-shortcuts.csv';
        actions.appendChild(link);
        link.click(); link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
        message(rows.length ? 'Exported ' + rows.length + ' folder' + (rows.length === 1 ? '' : 's') + ' in menu order.' : 'Downloaded an empty CSV template. Add one folder per row.');
      } catch (error) { message(error.message, true); }
    };
    const upload = button(mounts ? 'Import folder list' : 'Import folder CSV');
    const file = document.createElement('input');
    file.type = 'file'; file.hidden = true; file.accept = mounts ? '.csv,.txt,text/csv,text/plain' : '.csv,text/csv';
    actions.append(file, status);
    upload.onclick = function () { file.click(); };
    file.onchange = async function () {
      const selected = file.files[0];
      if (!selected) return;
      upload.disabled = true;
      message('Reading ' + selected.name + '…');
      try {
        if (selected.size > 2 * 1024 * 1024) throw Error('Folder lists must fit in 2 MiB.');
        const text = new TextDecoder('utf-8', { fatal: true }).decode(await selected.arrayBuffer());
        const lines = text.split(/\r\n|\n|\r/).filter(line => line.trim() !== '');
        const plain = mounts && /\.txt$/i.test(selected.name);
        const header = plain ? [] : readRow(lines[0] || '', 1).map(value => value.trim());
        const matches = expected => header.length === expected.length && header.every((value, i) => value === expected[i]);
        let rows;
        if (plain) {
          rows = checkedRows(lines.map(line => [line]), true);
        } else if (matches(columns)) {
          rows = checkedRows(lines.slice(1).map((line, i) => readRow(line, i + 2)), mounts);
        } else if (mounts && matches(shortcutColumns)) {
          rows = checkedRows(resolveShortcuts(checkedRows(lines.slice(1).map((line, i) => readRow(line, i + 2)), false)), true);
        } else {
          throw Error('Expected CSV columns: ' + columns.join(', ') + '. Export a folder list here for a template.');
        }
        const result = stage(rows);
        const count = rows.length + ' folder' + (rows.length === 1 ? '' : 's');
        message(result || 'Imported ' + count + ' into the draft. ' + (mounts ? 'Choose Update Docker to load folders.' : 'Choose Save folder menu to apply.'));
      } catch (error) { message(error.message, true); }
      finally { upload.disabled = false; file.value = ''; }
    };
    return message;
  }

  window.StreamFolderList = { mount: mount };
})();
