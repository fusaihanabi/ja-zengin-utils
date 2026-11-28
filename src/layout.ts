export const ZENGIN_RECORD_LENGTH = 120

export interface ZenginFieldLayout {
  readonly name: string
  readonly offset: number
  readonly length: number
}

function layout<T extends Record<string, readonly [number, number]>>(fields: T): Readonly<Record<keyof T, ZenginFieldLayout>> {
  const entries = Object.entries(fields).map(([name, [offset, length]]) => [name, Object.freeze({ name, offset, length })])
  return Object.freeze(Object.fromEntries(entries)) as Readonly<Record<keyof T, ZenginFieldLayout>>
}

export const zenginRecordLayouts = Object.freeze({
  header: layout({
    recordType: [0, 1], transferType: [1, 2], encoding: [3, 1], payerCode: [4, 10],
    payerName: [14, 40], transferDate: [54, 4], bankCode: [58, 4], bankName: [62, 15],
    branchCode: [77, 3], branchName: [80, 15], depositType: [95, 1], accountNumber: [96, 7],
    reserved: [103, 17],
  }),
  data: layout({
    recordType: [0, 1], bankCode: [1, 4], bankName: [5, 15], branchCode: [20, 3],
    branchName: [23, 15], clearingHouseCode: [38, 4], depositType: [42, 1], accountNumber: [43, 7],
    recipientName: [50, 30], amount: [80, 10], newCode: [90, 1],
    customerCode1: [91, 10], customerCode2: [101, 10], ediInformation: [91, 20],
    transferClassification: [111, 1], ediIndicator: [112, 1], reserved: [113, 7],
  }),
  trailer: layout({
    recordType: [0, 1], count: [1, 6], totalAmount: [7, 12], reserved: [19, 101],
  }),
  end: layout({ recordType: [0, 1], reserved: [1, 119] }),
})
