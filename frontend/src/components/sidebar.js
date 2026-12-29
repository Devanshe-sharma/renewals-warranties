import React, { useContext } from 'react';
import { Drawer } from '@mui/material';
import { useLocation, Link } from 'react-router-dom';
import { UserContext } from '../context/UserContext';
import { canAccessRenewalsArea } from '../utils/access';
import { useLayout } from '../context/LayoutContext';
import Icon from '../bo/icons';
import logo from '../assets/brisk-olive-logo.png';
import '../bo/bo.css';

// Brisk Olive norm sidebar: white, 260px, logo on top, one item per module,
// the current module filled lime with a white dot. Sub-pages of a module
// (All Tickets / My Tickets) are the top bar's menus, not sidebar items.
// Desktop: always visible. Small screens: a slide-out menu opened from the
// top bar's menu button, closed again by picking a page.
export default function Sidebar() {
  const location = useLocation();
  const { user } = useContext(UserContext);
  const { isMobile, menuOpen, setMenuOpen } = useLayout();
  const closeOnMobile = () => { if (isMobile) setMenuOpen(false); };

  const path = location.pathname;
  const under = (prefix) => path === prefix || path.startsWith(prefix + '/');

  const items = [
    ...(canAccessRenewalsArea(user)
      ? [
          { to: '/', text: 'Renewal Items Master', icon: 'grid', active: path === '/' || path === '/renewals' },
          { to: '/updaterenewal', text: 'Renewals Records', icon: 'records', active: under('/updaterenewal') },
          { to: '/categories', text: 'Categories', icon: 'tag', active: under('/categories') },
        ]
      : []),
    { to: '/tickets', text: 'Tickets', icon: 'ticket', active: under('/tickets') },
    { to: '/travel', text: 'Travel Management', icon: 'plane', active: under('/travel') },
  ];

  return (
    <Drawer
      className="bo-drawer"
      variant={isMobile ? 'temporary' : 'permanent'}
      open={isMobile ? menuOpen : true}
      onClose={() => setMenuOpen(false)}
      ModalProps={{ keepMounted: true }}
      sx={{ width: 'var(--sidebar-width)', flexShrink: 0 }}
    >
      <aside className="bo bo-side">
        <div className="bo-logo">
          <img src={logo} alt="Brisk Olive" width="138" height="48" />
        </div>
        <nav className="bo-navs" aria-label="Main">
          {items.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="bo-nav"
              aria-current={item.active ? 'page' : undefined}
              onClick={closeOnMobile}
            >
              <Icon name={item.icon} size={20} />
              {item.text}
            </Link>
          ))}
        </nav>
        <div className="bo-side-foot">Brisk Olive · Admin</div>
      </aside>
    </Drawer>
  );
}
