import { IsString, IsInt, IsOptional, MaxLength, Min } from 'class-validator';

export class CreateOfferDto {
  @IsString()
  listingId: string;

  @IsInt()
  @Min(100)
  offerAmount: number; // ZAR cents — PER ITEM

  /**
   * Units the buyer is offering for (2026-12-09). Omitted = 1. Only an
   * inventory-tracked BUY_NOW listing accepts >1; the service validates it
   * against quantityAvailable and stores it on the offer.
   */
  @IsOptional()
  @IsInt()
  @Min(1)
  quantity?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  buyerNote?: string;
}
