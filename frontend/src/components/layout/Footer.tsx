import { Facebook, Instagram, Mail, MapPin, Phone } from "lucide-react";
import { Link } from "react-router-dom";

export default function Footer() {
  return (
    <footer className="customer-footer">
      <div className="customer-shell customer-footer-inner">
        <div className="customer-footer-grid">
          <div>
            <img src="/images/katana-logo.jpg" alt="Katana Sushi" className="customer-footer-logo" />
            <p className="customer-footer-tagline">Crafted sushi for every moment.</p>
          </div>

          <div>
            <h4 className="customer-footer-heading">Follow Us</h4>
            <div className="customer-footer-links">
              <a href="https://www.facebook.com/profile.php?id=61578608710050" target="_blank" rel="noreferrer" className="customer-footer-link">
                <span className="customer-footer-icon"><Facebook className="h-4 w-4" /></span>
                <span>Katana on Facebook</span>
              </a>
              <a href="https://www.instagram.com/katanaaa_sushi?igsh=MTdpdW45aW1tdWduNw%3D%3D" target="_blank" rel="noopener noreferrer" className="customer-footer-link">
                <span className="customer-footer-icon"><Instagram className="h-4 w-4" /></span>
                <span>@katanaaa_sushi on Instagram</span>
              </a>
            </div>
          </div>

          <div>
            <h4 className="customer-footer-heading">Support</h4>
            <div className="customer-footer-links">
              <div className="customer-footer-link">
                <span className="customer-footer-icon"><MapPin className="h-4 w-4" /></span>
                <span>DLU building, Lumiyap Divisoria, Zamboanga City, Philippines, 7000</span>
              </div>
              <a href="tel:09052458623" className="customer-footer-link">
                <span className="customer-footer-icon"><Phone className="h-4 w-4" /></span>
                <span>0905 245 8623</span>
              </a>
              <a href="mailto:katana@example.com" className="customer-footer-link">
                <span className="customer-footer-icon"><Mail className="h-4 w-4" /></span>
                <span>katana@example.com</span>
              </a>
            </div>
          </div>

          <div>
            <h4 className="customer-footer-heading">Menu</h4>
            <ul className="customer-footer-menu">
              <li><Link to="/">Home</Link></li>
              <li><Link to="/menu">Menu</Link></li>
              <li><Link to="/reserve">Dine In</Link></li>
              <li><Link to="/catering">Cater</Link></li>
              <li><Link to="/reservation/status">Status</Link></li>
            </ul>
          </div>
        </div>

        <div className="customer-footer-copyright">
          © 2026 Katana Sushi. All rights reserved.
        </div>
      </div>
    </footer>
  );
}
