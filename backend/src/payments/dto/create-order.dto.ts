import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsOptional,
  IsInt,
  IsBoolean,
  Equals,
  Min,
  ValidateIf,
  ValidateNested,
  ArrayMinSize,
  ArrayMaxSize,
  IsArray,
} from 'class-validator';
import { Type } from 'class-transformer';
import { DeliveryOption, PaymentProvider, ShippingMethod } from '@prisma/client';
import { DeliveryAddressDto } from './create-transaction.dto';

// One line of a multi-item cart. A subset of CreateTransactionDto. BUY_NOW
// only (auctions / swaps stay single-item; an accepted BUY_NOW offer may ride
// in a basket through `offerId`), and as of P6-A a
// firearm BUY_NOW line MAY ride in the cart: it never courier-ships and never
// consolidates — it branches to its own DEALER_TRANSFER or PRIVATE_ARRANGE
// route after payment, exactly like a single-item firearm buy. So the firearm
// fields (attestation + in-person consent + optional dealer) live here too,
// validated the same way the single-item DTO validates them. Each line still
// picks its own shipping method + target, because shipping is per-listing.
export class CreateOrderLineDto {
  @IsString()
  @IsNotEmpty()
  listingId: string;

  // Accepted Marketplace (BUY_NOW) offer, if this line is the agreed price
  // rather than the listing price. The server resolves the price and quantity
  // from the offer; any price/qty shown in the browser is never trusted.
  // Omitted for an ordinary catalogue line.
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  offerId?: string;

  @IsEnum(ShippingMethod)
  shippingMethod: ShippingMethod;

  @ValidateIf((o) => o.shippingMethod === 'COURIER')
  @ValidateNested()
  @Type(() => DeliveryAddressDto)
  deliveryAddress?: DeliveryAddressDto;

  @ValidateIf((o) => o.shippingMethod === 'COURIER')
  @IsOptional()
  @IsEnum(DeliveryOption)
  deliveryOption?: DeliveryOption;

  @ValidateIf((o) => o.shippingMethod === 'COURIER' && o.deliveryOption === 'STORE_PICKUP')
  @IsInt()
  @Min(1)
  pickupPointLocationId?: number;

  // Firearm DEALER_TRANSFER: buyer's chosen receiving dealer. OPTIONAL — the
  // buyer nominates any SAPS-licensed dealer after the sale and payout is gated
  // on the DealerVerificationService stock-in, not a pre-picked dealerId.
  @IsOptional()
  @IsString()
  dealerId?: string;

  // PRIVATE_ARRANGE ("arrange in person"): explicit consent flag. The in-person
  // handover terms are accepted with the Terms of Service at registration, so
  // checkout carries no consent screen; the client still sends `true`. Must be
  // `true` for an in-person line — the service refuses the line and its
  // immediate payout without it (defence in depth).
  @ValidateIf((o) => o.shippingMethod === 'PRIVATE_ARRANGE')
  @IsBoolean()
  @Equals(true, {
    message:
      'Private arrangement requires acceptance of the Terms of Service.',
  })
  privateArrangeConsent?: boolean;

  // M33 — 18+/competency attestation. The service re-checks listing.isFirearm
  // server-side and refuses the line if this isn't true on a firearm listing.
  // Non-firearm lines ignore it. Mirrors CreateTransactionDto.
  @IsOptional()
  @IsBoolean()
  firearmAttestation18Plus?: boolean;

  // Collection papers acknowledgement (trailer / caravan). Was missing here,
  // which made a requiresPapers listing unbuyable from the cart: the service
  // gate demands it, the line had no way to carry it, and the failure was
  // masked only because the one requiresPapers category is also collectionOnly
  // and the cart rejects those earlier. Mirrors CreateTransactionDto.
  @IsOptional()
  @IsBoolean()
  collectionPapersAccepted?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  quantity?: number;
}

export class CreateOrderDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20) // sane cap; a single-seller cart shouldn't exceed this
  @ValidateNested({ each: true })
  @Type(() => CreateOrderLineDto)
  lines: CreateOrderLineDto[];

  // Location / no-refund terms are accepted in the Terms of Service at
  // registration, so cart checkout no longer carries a separate tick.
  @IsOptional()
  @IsBoolean()
  buyerTermsAccepted?: boolean;

  /**
   * The rail that captures the ONE order payment. LOCKED at checkout: the same
   * provider must refund and pay out every child transaction (no cross-rail
   * failover). YOCO belongs to the motivation paygate and is refused by the
   * service; the DTO accepts the enum only so the service can name the refusal.
   */
  @IsOptional()
  @IsEnum(PaymentProvider)
  paymentProvider?: PaymentProvider;
}
