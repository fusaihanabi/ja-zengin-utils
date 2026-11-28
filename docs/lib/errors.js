export function success(value) {
    return { ok: true, value };
}
export function failure(...issues) {
    return { ok: false, issues };
}
