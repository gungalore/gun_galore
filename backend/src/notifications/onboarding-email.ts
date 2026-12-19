/**
 * Pure copy/link builders for the two one-time onboarding emails.
 *
 * WhatsApp accepts a prefilled message through its official click-to-chat
 * link. With no phone number it opens WhatsApp's chat/contact picker; the
 * member chooses who receives it. We never read contacts or send anything.
 */
export function whatsappShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function welcomeShareMessage(siteUrl: string): string {
  return `I'm buying and selling outdoor gear on ALL Outdoor. Take a look: ${siteUrl}`;
}

export function listingShareMessage(
  listingTitle: string,
  listingUrl: string,
): string {
  return `${listingTitle} is listed on ALL Outdoor. Take a look: ${listingUrl}`;
}
