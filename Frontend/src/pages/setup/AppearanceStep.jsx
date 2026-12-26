import {
  Monitor,
  Moon,
  Sun,
  ShoppingCart,
  Package,
  Users,
  Search,
  Menu,
  Boxes,
  CircleUser,
} from 'lucide-react';
import { FONT_FAMILIES } from '../constants/theme';

import { modes } from './appearance';
const colors = ['#0891b2', '#2563eb', '#4f46e5', '#9333ea', '#059669', '#d97706'];
function Preview({ style, name }) {
  return (
    <div className="au-preview">
      <h3>معاينة مباشرة للمظهر</h3>
      <div
        className={'au-mini ' + style.mode}
        style={{
          '--page-font-family': style.font_family,
          '--tint': style.theme_color,
          fontSize: style.font_size,
        }}
      >
        <div>
          <Menu size={15} />
          <b>{name || 'Axon POS'}</b>
          <CircleUser size={16} />
        </div>
        <section>
          <nav>
            <Boxes size={18} />
            <ShoppingCart size={18} />
            <Users size={18} />
          </nav>
          <article>
            <b>مرحباً بك، مدير النظام</b>
            <div>
              {[
                [ShoppingCart, 'المبيعات', '850,000'],
                [Package, 'المواد', '1,250'],
                [Users, 'الزبائن', '382'],
              ].map(([Icon, label, v]) => (
                <span key={label}>
                  <Icon size={15} />
                  {label}
                  <strong>{v}</strong>
                </span>
              ))}
            </div>
            <div>
              <Search size={15} />
              <input placeholder="البحث عن مادة" aria-label="حقل تجريبي" readOnly />
              <button disabled>إضافة</button>
            </div>
            <table>
              <thead>
                <tr>
                  <th>المادة</th>
                  <th>الكمية</th>
                  <th>السعر</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>قهوة</td>
                  <td>2</td>
                  <td>12,000</td>
                </tr>
                <tr>
                  <td>شاي</td>
                  <td>3</td>
                  <td>6,000</td>
                </tr>
              </tbody>
            </table>
          </article>
        </section>
      </div>
    </div>
  );
}

export function AppearanceStep({ style, change, name }) {
  return (
    <div className="au-pair au-appearance">
      <div className="au-card">
        <h3>المظهر الافتراضي</h3>
        <div className="au-choices">
          {[Sun, Moon, Monitor].map((Icon, i) => {
            const value = Object.keys(modes)[i];
            return (
              <button key={value} aria-pressed={style.mode === value} onClick={() => change({ mode: value })}>
                <div className={'au-thumbnail ' + value}>
                  <i />
                  <i />
                  <i />
                </div>
                <Icon size={15} />
                {modes[value]}
              </button>
            );
          })}
        </div>
        <label>
          الخط العربي
          <select value={style.font_family} onChange={(e) => change({ font_family: e.target.value })}>
            {Object.entries(FONT_FAMILIES).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <h3>لون التمييز</h3>
        <div className="au-colors">
          {colors.map((color, i) => (
            <button
              key={color}
              style={{ background: color }}
              aria-label={['فيروزي', 'أزرق', 'نيلي', 'بنفسجي', 'أخضر', 'برتقالي'][i]}
              aria-pressed={color === style.theme_color}
              onClick={() => change({ theme_color: color })}
            >
              {style.theme_color === color ? '✓' : ''}
            </button>
          ))}
        </div>
        <h3>حجم الواجهة</h3>
        <div className="au-choices">
          {['مريحة', 'متوازنة', 'مضغوطة'].map((label, i) => {
            const font_size = ['16px', '14px', '12px'][i];
            return (
              <button
                key={label}
                onClick={() => change({ font_size })}
                aria-pressed={style.font_size === font_size}
              >
                {label}
              </button>
            );
          })}
        </div>
        <p>تُحفظ اختيارات المظهر على هذا الجهاز فقط.</p>
      </div>
      <Preview style={style} name={name} />
    </div>
  );
}
