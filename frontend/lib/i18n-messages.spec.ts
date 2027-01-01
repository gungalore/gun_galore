import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import af from '@/messages/af.json';

function flatten(
  value: Record<string, unknown>,
  prefix = '',
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof child === 'string') out[path] = child;
    else if (child && typeof child === 'object') {
      Object.assign(out, flatten(child as Record<string, unknown>, path));
    }
  }
  return out;
}

const EN = flatten(en);
const AF = flatten(af);

describe('translation catalogues', () => {
  it('define the same keys in English and Afrikaans', () => {
    expect(Object.keys(AF).sort()).toEqual(Object.keys(EN).sort());
  });

  it('never ship an empty translation', () => {
    for (const [key, value] of [...Object.entries(EN), ...Object.entries(AF)]) {
      expect(value.trim(), key).not.toBe('');
    }
  });

  it('include the shared chrome namespaces used across the site', () => {
    for (const key of [
      'Nav.signIn',
      'Footer.brandDescription',
      'Welcome.lookAround',
      'CheckoutChrome.secureCheckout',
      'ShellHeader.back',
      'ViewMode.community',
      'PwaMenu.menu',
      'CategoryMenu.loadError',
      'ThemeToggle.switchToDark',
      'Cart.items',
      'Urgent.allClear',
      'Search.placeholder',
      'Install.installApp',
      'Home.resultsInSurface',
      'Hero.headline',
      'HomeInfo.heading',
      'HomePartners.description',
      'CrossSell.subtitle',
      'Pagination.next',
      'SaveSearch.manageAlerts',
      'ListingCard.startingBid',
      'SellerPromo.line2',
      'Motivation.boughtFirearm',
      'Filters.allProvinces',
      'Filters.attrFrom',
      'PwaHome.greeting',
      'AccountMenu.paperWorkVault',
      'ProfileMenu.profileCompleteness',
      'Wishlist.signInHint',
      'SavedCount.label',
      'SellerRating.label',
      'Verification.idVerified',
      'UrgencyChip.onlyLeft',
      'UserBadge.expertHelp',
      'AccountMenu.reportBug',
      'SellerRating.aria',
      'Auth.signIn',
      'Auth.errorTooManyAttempts',
      'Password.hint',
      'Password.ruleSpecial',
      'SignUp.stepPhone',
      'SignUp.verifyAccountError',
      'Auth.verifyEmailTitle',
      'Auth.verifyPhoneLead',
      'Account.statNeedAnswer',
      'Account.kycVerified',
      'Account.signOut',
      'CommunityFeed.gateMembersOnly',
      'CommunityThread.close',
      'CommunityManage.feedPreferences',
      'CommunityRoutes.communityRoute',
      'CommunityProfile.loading',
      'HelpCentre.support.title',
      'HowSellingWorks.title',
      'ConditionGuide.title',
      'ProfilePage.idVerified',
      'ProfileEdit.errorGeneric',
      'Dashboard.profileProgress.greeting',
      'Settings.title',
      'Inbox.messages.title',
      'WishlistPage.title',
      'SaleDeadlines.title',
      'CloseAccount.title',
      'CheckoutFlow.deliveryMethods.courier',
      'CartPage.trail.cart',
      'ListingDetail.page.notFound',
      'ListingWidgets.faq.heading',
      'SellListing.modes.buyNow.name',
      'SharedForms.push.installHint',
      'NotFoundPage.heading',
      'ErrorPage.heading',
      'InstallHelp.installApp',
    ]) {
      expect(EN[key], key).toBeTruthy();
      expect(AF[key], key).toBeTruthy();
    }
  });

  it('keeps the approved Afrikaans preference wording', () => {
    expect(AF['Preferences.title']).toBe('Kies jou voorkeure');
    expect(AF['Preferences.continue']).toBe('Gaan voort');
    expect(AF['Preferences.skipForNow']).toBe('Slaan vir eers oor');
  });
});
