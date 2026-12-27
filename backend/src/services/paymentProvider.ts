import { Prisma } from '@prisma/client';
import { env } from '../config/env.js';
import { verifyHmacSha256 } from '../utils/crypto.js';
import { ServiceUnavailableError } from '../utils/errors.js';

export interface CheckoutOrderPayload {
  orderCode: string;
  amountPaise: number;
  currency: string;
  description: string;
}

export interface CheckoutInstructions {
  providerName: string;
  mode: 'MANUAL_RECONCILIATION' | 'GATEWAY_CHECKOUT' | 'PLAY_BILLING';
  requiresManualVerification: boolean;
  upiIntentUri: string | null;
  gpayConfigured: boolean;
  payeeLabel: string;
  instructions: string;
}

export interface GPayConfigValue {
  enabled: boolean;
  upiVpa: string;
  payeeName: string;
  merchantCode: string;
  instructions: string;
}

export async function getEffectiveGPayConfig(tx: Prisma.TransactionClient): Promise<GPayConfigValue> {
  const setting = await tx.systemSetting.findUnique({ where: { key: 'gpay_manual_config' } });
  const stored = (setting?.value as Partial<GPayConfigValue> | null) ?? {};

  const upiVpa = stored.upiVpa?.trim() || env.GPAY_UPI_VPA.trim();
  const enabled = stored.enabled ?? env.GPAY_ENABLED;
  const payeeName = stored.payeeName?.trim() || env.GPAY_PAYEE_NAME;
  const merchantCode = stored.merchantCode?.trim() || env.GPAY_MERCHANT_CODE;
  const instructions = stored.instructions?.trim() || env.GPAY_INSTRUCTIONS;

  return { enabled, upiVpa, payeeName, merchantCode, instructions };
}

export interface PaymentProviderAdapter {
  readonly name: string;
  buildCheckoutInstructions(
    tx: Prisma.TransactionClient,
    order: CheckoutOrderPayload,
  ): Promise<CheckoutInstructions>;
  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean;
}

export class GPayManualUpiProvider implements PaymentProviderAdapter {
  public readonly name = 'GPAY_MANUAL_UPI';

  async buildCheckoutInstructions(
    tx: Prisma.TransactionClient,
    order: CheckoutOrderPayload,
  ): Promise<CheckoutInstructions> {
    const cfg = await getEffectiveGPayConfig(tx);
    const amountInr = (order.amountPaise / 100).toFixed(2);
    const isConfigured = cfg.enabled && cfg.upiVpa.length > 0;

    let upiIntentUri: string | null = null;
    if (isConfigured) {
      const params = new URLSearchParams({
        pa: cfg.upiVpa,
        pn: cfg.payeeName || 'MESSURGE Promotions',
        tr: order.orderCode,
        tn: `MESSURGE ${order.orderCode}`,
        am: amountInr,
        cu: order.currency || 'INR',
      });
      if (cfg.merchantCode) {
        params.set('mc', cfg.merchantCode);
      }
      upiIntentUri = `upi://pay?${params.toString()}`;
    }

    return {
      providerName: this.name,
      mode: 'MANUAL_RECONCILIATION',
      requiresManualVerification: true,
      upiIntentUri,
      gpayConfigured: isConfigured,
      payeeLabel: cfg.payeeName || 'MESSURGE Promotions',
      instructions: isConfigured
        ? `${cfg.instructions} Reference code: ${order.orderCode}.`
        : 'Manual GPay UPI configuration is not yet enabled by the owner. Order created safely; contact support or wait for owner configuration before paying.',
    };
  }

  verifyWebhookSignature(): boolean {
    // Personal GPay / manual UPI does NOT support automated payment webhooks
    return false;
  }
}

export class RazorpayGatewayProvider implements PaymentProviderAdapter {
  public readonly name = 'RAZORPAY';

  async buildCheckoutInstructions(
    _tx: Prisma.TransactionClient,
    _order: CheckoutOrderPayload,
  ): Promise<CheckoutInstructions> {
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      throw new ServiceUnavailableError(
        'Razorpay merchant gateway credentials are not configured.',
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
      );
    }
    return {
      providerName: this.name,
      mode: 'GATEWAY_CHECKOUT',
      requiresManualVerification: false,
      upiIntentUri: null,
      gpayConfigured: false,
      payeeLabel: 'MESSURGE',
      instructions: 'Complete checkout using the Razorpay payment gateway.',
    };
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean {
    if (!env.RAZORPAY_WEBHOOK_SECRET) return false;
    return verifyHmacSha256(rawBody, signatureHeader, env.RAZORPAY_WEBHOOK_SECRET);
  }
}

export class GooglePlayBillingProvider implements PaymentProviderAdapter {
  public readonly name = 'GOOGLE_PLAY';

  async buildCheckoutInstructions(
    _tx: Prisma.TransactionClient,
    _order: CheckoutOrderPayload,
  ): Promise<CheckoutInstructions> {
    return {
      providerName: this.name,
      mode: 'PLAY_BILLING',
      requiresManualVerification: false,
      upiIntentUri: null,
      gpayConfigured: false,
      payeeLabel: 'Google Play',
      instructions: 'Purchase through Google Play Billing inside the Android app; purchase token will be verified server-side.',
    };
  }

  verifyWebhookSignature(): boolean {
    return false;
  }
}

export function getPaymentProvider(method: 'GPAY_UPI' | 'RAZORPAY' | 'GOOGLE_PLAY'): PaymentProviderAdapter {
  switch (method) {
    case 'RAZORPAY':
      return new RazorpayGatewayProvider();
    case 'GOOGLE_PLAY':
      return new GooglePlayBillingProvider();
    case 'GPAY_UPI':
    default:
      return new GPayManualUpiProvider();
  }
}
