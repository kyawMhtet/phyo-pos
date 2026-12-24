// The shop's own details, printed on every voucher so customers know where to pay
// and how to reach the shop. Change them here.
export const SHOP = {
  wallets: ["KBZPay", "Wave Money"],
  payNumber: "09420240301",
  payName: "Aung Phyo Thu",
  address: "25(A), U Cho Street, Hlaing Township, Yangon.",
  phone: "09420240301",
};

// "09420240301" → "09 420 240 301", easier to read off paper and type in.
export function groupPhone(phone: string): string {
  return phone.replace(/^(09)(\d{3})(\d{3})(\d{3,})$/, "$1 $2 $3 $4");
}
