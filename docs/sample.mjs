/** Fictional format-test data. The zero bank and branch codes are placeholders. */
export const sampleTransfer = Object.freeze({
  header: Object.freeze({
    type: "header",
    payerCode: "0000000021",
    payerName: "ｶ)ﾃﾞﾓｹｲﾘ",
    transferDate: "0425",
    originator: Object.freeze({ bankCode: "0000", branchCode: "000", depositType: "1", accountNumber: "0000001" }),
  }),
  records: Object.freeze([
    Object.freeze({
      type: "data",
      recipient: Object.freeze({ bankCode: "0000", branchCode: "000", depositType: "1", accountNumber: "0000002", recipientName: "ﾃﾞﾓ ｶﾅ" }),
      amount: 12500n,
      reference: Object.freeze({ type: "customer", code1: "DEMO000001" }),
    }),
    Object.freeze({
      type: "data",
      recipient: Object.freeze({ bankCode: "0000", branchCode: "000", depositType: "2", accountNumber: "0000003", recipientName: "ﾊﾟｲﾛﾂﾄ ｻﾝﾌﾟﾙ" }),
      amount: 4800n,
      reference: Object.freeze({ type: "edi", information: "TEST/002" }),
    }),
  ]),
})
