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
    if (!rows.length || rows.length > limit) throw Error('Choose between 1 and ' + limit + ' folders.');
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

  function mount(actions, { kind, read, stage, message, exportOnly = false }) {
    const mounts = kind === 'mounts';
    const columns = mounts ? mountColumns : shortcutColumns;
    function button(label) {
      const control = document.createElement('button');
      control.type = 'button';
      control.className = 'settings-small-button';
      control.textContent = label;
      actions.appendChild(control);
      return control;
    }
    const download = button('Export folder CSV');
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
    if (exportOnly) return;
    const upload = button(mounts ? 'Import folder list' : 'Import folder CSV');
    const file = document.createElement('input');
    file.type = 'file'; file.hidden = true; file.accept = mounts ? '.csv,.txt,text/csv,text/plain' : '.csv,text/csv';
    actions.appendChild(file);
    upload.onclick = function () { file.click(); };
    file.onchange = async function () {
      const selected = file.files[0];
      file.value = '';
      if (!selected) return;
      upload.disabled = true;
      try {
        if (selected.size > 2 * 1024 * 1024) throw Error('Folder lists must fit in 2 MiB.');
        const text = new TextDecoder('utf-8', { fatal: true }).decode(await selected.arrayBuffer());
        const lines = text.split(/\r\n|\n|\r/).filter(line => line.trim() !== '');
        const plain = mounts && /\.txt$/i.test(selected.name);
        if (!plain) {
          const header = readRow(lines.shift() || '', 1);
          if (header.length !== columns.length || columns.some((key, i) => header[i].trim() !== key))
            throw Error('Expected CSV columns: ' + columns.join(', ') + '. Export a folder list here for a template.');
        }
        if (lines.length > (mounts ? 256 : 64)) throw Error('The file contains too many folders.');
        const rows = checkedRows(lines.map((line, i) => plain ? [line] : readRow(line, i + 2)), mounts);
        if (!actions.isConnected || !actions.closest('dialog')?.open) return;
        stage(rows);
        message('Imported ' + rows.length + ' folder' + (rows.length === 1 ? '' : 's') + ' into the draft. ' + (mounts ? 'Review the order, then choose Update Docker to load folders.' : 'Review the order and save to apply.'));
      } catch (error) { message(error.message, true); }
      finally { upload.disabled = false; }
    };
  }

  window.StreamFolderList = { mount: mount };
})();
