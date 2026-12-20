import QRCode from "qrcode";

export interface BuildUpiPaymentInput {
  upiId: string;
  payeeName: string;
  amountInr: number;
  reference: string;
}

export interface UpiPaymentData {
  upiUri: string;
  upiDeepLink: string;
  qrDataUrl: string;
  qrImageDataUrl: string;
  qrBuffer: Buffer;
}

export function buildUpiUri(input: BuildUpiPaymentInput): string {
  const upiId = input.upiId.trim();
  const payeeName = input.payeeName.trim();
  const reference = input.reference.trim();
  const amount = Math.max(0, Math.round(input.amountInr));
  const amountStr = `${amount}.00`;

  return (
    `upi://pay?pa=${encodeURIComponent(upiId)}` +
    `&pn=${encodeURIComponent(payeeName)}` +
    `&am=${amountStr}` +
    `&cu=INR` +
    `&tn=${encodeURIComponent(reference)}`
  );
}

export async function buildUpiPaymentData(
  input: BuildUpiPaymentInput
): Promise<UpiPaymentData> {
  const upiUri = buildUpiUri(input);

  const [qrDataUrl, qrBuffer] = await Promise.all([
    QRCode.toDataURL(upiUri, {
      width: 256,
      margin: 1,
      errorCorrectionLevel: "M",
    }),
    QRCode.toBuffer(upiUri, {
      type: "png",
      width: 256,
      margin: 1,
      errorCorrectionLevel: "M",
    }),
  ]);

  return {
    upiUri,
    upiDeepLink: upiUri,
    qrDataUrl,
    qrImageDataUrl: qrDataUrl,
    qrBuffer,
  };
}
