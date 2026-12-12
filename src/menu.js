// Default dropdown items for the header menu — the owner can change all of these in Admin › Menu.
const DROP_DEFAULT = {
  support: [
    { label: 'Request a Service', sub: 'Book a technician', url: '#service', icon: 'tool' },
    { label: 'Track Ticket', sub: 'Repair / service status', url: '/track', icon: 'clock' },
    { label: 'AMC Plans', sub: 'Annual maintenance', url: '/page/amc-plans', icon: 'shield' },
    { label: 'Warranty & Returns', sub: 'Policy & claims', url: '/page/warranty', icon: 'check' },
    { label: 'Support Centre →', url: '/support', all: true },
  ],
  about: [
    { label: 'About IT Paradise', sub: 'Since 2006', url: '/about', icon: 'shield' },
    { label: 'Photo Gallery', sub: 'Our installations', url: '/gallery', icon: 'camera' },
    { label: 'Testimonials', sub: 'What clients say', url: '/testimonials', icon: 'star' },
    { label: 'Brands', sub: 'Partners we support', url: '/brands', icon: 'grid' },
    { label: 'Contact Us', sub: 'Visit, call or WhatsApp', url: '/contact', icon: 'pin' },
    { label: 'Become a Dealer', sub: 'Dealer prices & online orders', url: '/dealer/login', icon: 'user', dealer: true },
  ],
  solutions: [{ label: 'Solutions by Project →', url: '/#solutions', all: true }],
  brands: [{ label: 'All Brands →', url: '/brands', all: true }],
};
const MENU_ICONS = ['tool', 'clock', 'shield', 'check', 'camera', 'star', 'grid', 'pin', 'user', 'phone', 'wa', 'doc', 'cart', 'quote', 'home', 'building', 'cap', 'factory', 'store', 'chat', 'globe', 'download', 'play', 'zoom'];
function withDrops(nav, { dealerEnabled, dealer }) {
  return nav.map(m => {
    const kids = Array.isArray(m.children) ? m.children : (DROP_DEFAULT[m.kind] || []);
    const drop = m.kind === 'products' ? [] : kids.filter(x => x && x.on !== false && x.label && (!x.dealer || (dealerEnabled && !dealer)));
    return { ...m, drop };
  });
}
module.exports = { DROP_DEFAULT, MENU_ICONS, withDrops };
