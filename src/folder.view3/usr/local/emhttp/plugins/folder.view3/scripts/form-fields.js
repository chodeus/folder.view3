// The folder editor's and the settings page's switches, field names and dragged rows (loaded before folder.js and folderview3.js)

const FV3_TOGGLE_CLASSES = 'fv3-toggle fv3-toggle-rounded fv3-toggle-material fv3-toggle-pill';

// The CSS Tool's toggle style, '' until the page has read it
let fv3SwitchStyle = '';

// The saved settings. Throws where the request brings none: an empty set would pass for "nothing saved" and be saved over them
const fv3ReadSettings = async () => {
    const settings = fv3SafeParse(await $.get('/plugins/folder.view3/server/read_settings.php').promise(), null);
    if (!settings || typeof settings !== 'object') throw new Error('read_settings.php returned no settings');
    return settings;
};

// Unraid's switchButton fires a box's change event each time it draws it: held back, as the value is not new
const fv3DrawQuietly = (draw) => {
    const was = $.event.special.change;
    $.event.special.change = { ...was, trigger: () => false };
    try { draw(); } finally { $.event.special.change = was; }
};

// Draws each switch not yet drawn, or all of them in a new style. "default" is Unraid's own switchButton with the real checkbox
// kept see-through over it for the keyboard and screen readers (.fv3-switch-box): the widget alone hides it from both
const fv3DrawSwitches = (style = fv3SwitchStyle) => {
    if (!style) return;
    fv3SwitchStyle = style;
    fv3DrawQuietly(() => $('input.fv3-checkbox').each(function() {
        const $box = $(this);
        const drawn = $box.hasClass('fv3-switch-box');
        if (style !== 'default') {
            if (drawn) {
                $box.removeClass('fv3-switch-box').switchButton('destroy');
                $box.nextAll('.switch-button-background, .switch-button-label, div[style*="clear: left"]').remove();
            }
            $box.removeClass(FV3_TOGGLE_CLASSES).addClass(style === 'flat' ? 'fv3-toggle' : `fv3-toggle fv3-toggle-${style}`);
        } else if (!drawn) {
            $box.removeClass(FV3_TOGGLE_CLASSES).switchButton({ labels_placement: 'right', ...fv3SwitchLabels() });
            $box.addClass('fv3-switch-box').css('display', '').parent().addClass('fv3-switch-cell');
        }
    }));
};

// switchButton keeps its own state: after a box is set from code or the keyboard, its drawing follows here
const fv3SyncSwitches = ($boxes = $('input.fv3-switch-box')) => {
    fv3DrawQuietly(() => $boxes.each(function() { $(this).switchButton('option', 'checked', this.checked); }));
};
$(document).on('change', 'input.fv3-switch-box', function() { fv3SyncSwitches($(this)); });

// Names each field of a "caption: field" list after its caption, unless the page names it already
const fv3NameFields = (root) => {
    $(root).find('dd').children('input:not([type="hidden"]), select, button.ui-multiselect').each(function() {
        if (this.hasAttribute('aria-labelledby') || this.labels.length) return;
        const caption = $(this).parent().prevAll('dt')[0];
        caption.id ||= `fv3-label-${this.name}`;
        // The multiselect's button shows what is picked: read after the caption, not replaced by it
        if (this.type === 'button') this.id ||= `${caption.id}-button`;
        this.setAttribute('aria-labelledby', this.type === 'button' ? `${caption.id} ${this.id}` : caption.id);
    });
};

// Enter held down presses one button once: after a delete or behind a dialog the focus is already on the next one
document.addEventListener('keydown', (e) => {
    if (e.repeat && e.key === 'Enter' && e.target.closest('button, input[type="button"], input[type="submit"]')) e.preventDefault();
}, true);

let fv3RowFields = 0;
// Names a field in a table row after the row, then its column's heading
const fv3NameRowField = (field, rowName, headingId) => {
    field.id ||= `fv3-row-field-${++fv3RowFields}`;
    field.setAttribute('aria-label', rowName);
    field.setAttribute('aria-labelledby', `${field.id} ${headingId}`);
};

// Makes an element a button for the keyboard and a screen reader. A real <button> would take Unraid's button styles
const fv3ActAsButton = (el) => {
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    // Clicks when a key pressed here is let go: one held down would answer the dialog that the click opens
    let pressed = false;
    $(el).on('keydown keyup blur', (e) => {
        if (e.type === 'blur') { pressed = false; return; }
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        if (e.type === 'keydown') { pressed ||= !e.originalEvent.repeat; return; }
        if (pressed) el.click();
        pressed = false;
    });
};

// The dragged row goes in front of the first shown one whose middle is below the pointer, or to the end
const fv3PlaceDragged = (table, clientY, rows, dragged) => {
    const row = table.querySelector(dragged);
    if (!row) return;
    // Not offsetTop: Firefox measures it from another box once the table is not laid out as one
    const next = [...table.querySelectorAll(rows)].find((el) => {
        const { top, height } = el.getBoundingClientRect();
        return el !== row && el.style.display !== 'none' && clientY <= top + height / 2;
    });
    row.parentElement.insertBefore(row, next ?? null);
};

const FV3_HOLD_MS = 300;
const FV3_HOLD_SLOP = 10;
const FV3_EDGE = 60;
// A finger swiped over a row scrolls the page; one held still on it picks the row up. Distances are on the glass: a phone shows Unraid 7.0's
// and 7.1's pages zoomed out
const fv3TouchDrag = (table, rows, { pick, move, drop }) => {
    let held = null, from = null, at = null, timer = 0;
    const end = () => {
        clearTimeout(timer);
        const row = held;
        held = at = null;
        if (row) drop(row);
    };
    // Near the window's top or bottom edge the page scrolls on under the held row
    const scrollOn = () => {
        // A row that a redrawn list dropped gets no touchend
        if (!held?.isConnected) return;
        const { offsetTop: top, height, scale } = window.visualViewport, edge = FV3_EDGE / scale;
        const by = at === null ? 0 : at < top + edge ? -6 : at > top + height - edge ? 6 : 0;
        if (by) { window.scrollBy(0, by / scale); move(at); }
        requestAnimationFrame(scrollOn);
    };
    table.addEventListener('touchstart', (e) => {
        end();
        const row = e.target.closest(rows);
        if (!row || e.touches.length > 1 || e.target.closest('input, .fv3-switch-cell')) return;
        from = e.touches[0];
        timer = setTimeout(() => { held = row; pick(row); scrollOn(); }, FV3_HOLD_MS);
    }, { passive: true });
    // Must not be passive: the page would scroll and end the touch
    table.addEventListener('touchmove', (e) => {
        const { clientX, clientY } = e.touches[0];
        if (!held) { if (from && Math.hypot(clientX - from.clientX, clientY - from.clientY) * window.visualViewport.scale > FV3_HOLD_SLOP) clearTimeout(timer); return; }
        e.preventDefault();
        at = clientY;
        move(at);
    }, { passive: false });
    table.addEventListener('touchend', end);
    table.addEventListener('touchcancel', end);
    // A longer hold can become the browser's own drag, which cancels the touch: the row is dropped at the dragend
    table.addEventListener('dragstart', () => { clearTimeout(timer); held = at = null; });
};
