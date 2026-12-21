import { Link, useLocation } from "react-router-dom";
import { Header } from "@/components/layout/Header";
import { NavIcon } from "@/components/ui/Icon";
import { CustomerAddressBook } from "@/components/checkout/CustomerAddressBook";
import { useCustomerAuth } from "@/context/CustomerAuthContext";
import { useSession } from "@/context/SessionContext";

export function ProfilePage() {
  const location = useLocation();
  const { customer, isLoading } = useCustomerAuth();
  const { session } = useSession();
  const navigationState = location.state;
  const returnTo =
    navigationState &&
    typeof navigationState === "object" &&
    "returnTo" in navigationState &&
    typeof navigationState.returnTo === "string" &&
    navigationState.returnTo.startsWith("/") &&
    !navigationState.returnTo.startsWith("//")
      ? navigationState.returnTo
      : null;
  const loginParams = new URLSearchParams({
    auth: "login",
    returnTo: "/profile",
  });
  if (session.companyId) loginParams.set("companyId", session.companyId);
  if (session.branchId) loginParams.set("branchId", session.branchId);

  return (
    <main className="page">
      <Header />
      {returnTo && (
        <div className="menu-toolbar">
          <Link to={returnTo} className="menu-back">
            <NavIcon name="back" />
            Back to checkout
          </Link>
        </div>
      )}
      <header className="profile-address-heading">
        <p className="checkout__eyebrow">Your account</p>
        <h1 className="page-title">Saved Addresses</h1>
        <p>Manage your delivery locations from your account.</p>
      </header>
      {isLoading ? (
        <p className="checkout__hint" role="status">Loading your account…</p>
      ) : customer ? (
        <div className="profile-address-layout">
          <section className="profile-address-identity" aria-label="Customer profile">
            <div className="profile-avatar profile-address-identity__avatar"><NavIcon name="profile" /></div>
            <div className="profile-address-identity__details">
              <p className="profile-address-identity__label">Account details</p>
              <h2>{customer.name || "Customer"}</h2>
              <p className="profile-address-identity__mobile">{customer.mobile}</p>
            </div>
          </section>
          <section className="profile-address-section">
            <CustomerAddressBook
              customerId={customer.customerId}
              heading="Delivery addresses"
              headingDescription="Add, edit, or choose a default address for delivery."
              headingNote="Saved to your account and available when you check out on the menu app."
              mode="manage"
            />
          </section>
        </div>
      ) : (
        <div className="section text-center profile-address-layout">
          <div className="profile-avatar"><NavIcon name="profile" /></div>
          <h2 className="font-display text-2xl mb-2">Sign in to manage addresses</h2>
          <p className="text-brand-muted text-sm mb-8">
            Sign in once to manage your saved delivery addresses from your account.
          </p>
          <Link to={`/checkout?${loginParams.toString()}`} className="btn btn-primary">Sign in</Link>
        </div>
      )}
    </main>
  );
}
