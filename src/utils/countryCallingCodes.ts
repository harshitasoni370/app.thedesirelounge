import { getCountries, getCountryCallingCode, type CountryCode } from "libphonenumber-js/max";
import { getCountry } from "countries-and-timezones";

export interface CountryCallingCodeOption {
	country: CountryCode;
	name: string;
	callingCode: string;
	flag: string;
}

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });

function getFlag(country: CountryCode): string {
	return Array.from(country, (letter) => String.fromCodePoint(127397 + letter.charCodeAt(0))).join("");
}

export const COUNTRY_CALLING_CODES: CountryCallingCodeOption[] = getCountries()
	.map((country) => ({
		country,
		name: countryNames.of(country) || country,
		callingCode: getCountryCallingCode(country),
		flag: getFlag(country),
	}))
	.sort((left, right) => left.name.localeCompare(right.name));

// A calling code cannot distinguish regions within multi-timezone countries.
const PRIMARY_TIMEZONES: Partial<Record<CountryCode, string>> = {
	AR: "America/Argentina/Buenos_Aires",
	AU: "Australia/Sydney",
	BR: "America/Sao_Paulo",
	CA: "America/Toronto",
	CD: "Africa/Kinshasa",
	CL: "America/Santiago",
	CN: "Asia/Shanghai",
	CY: "Asia/Nicosia",
	DE: "Europe/Berlin",
	EC: "America/Guayaquil",
	ES: "Europe/Madrid",
	FM: "Pacific/Pohnpei",
	GL: "America/Nuuk",
	ID: "Asia/Jakarta",
	KI: "Pacific/Tarawa",
	KZ: "Asia/Almaty",
	MH: "Pacific/Majuro",
	MX: "America/Mexico_City",
	MY: "Asia/Kuala_Lumpur",
	NZ: "Pacific/Auckland",
	PF: "Pacific/Tahiti",
	PG: "Pacific/Port_Moresby",
	PS: "Asia/Gaza",
	PT: "Europe/Lisbon",
	RU: "Europe/Moscow",
	UA: "Europe/Kyiv",
	US: "America/New_York",
	UZ: "Asia/Tashkent",
	VN: "Asia/Ho_Chi_Minh",
};

export function getTimeZoneForCountry(country: CountryCode): string | undefined {
	return PRIMARY_TIMEZONES[country] || getCountry(country)?.timezones[0];
}

export function getCountryForCallingCode(callingCode: string, currentCountry?: CountryCode): CountryCode {
	const normalizedCallingCode = callingCode.replace(/\D/g, "");
	if (currentCountry && getCountryCallingCode(currentCountry) === normalizedCallingCode) return currentCountry;

	if (normalizedCallingCode === "1") return "US";
	if (normalizedCallingCode === "7") return "RU";
	if (normalizedCallingCode === "44") return "GB";

	return COUNTRY_CALLING_CODES.find((option) => option.callingCode === normalizedCallingCode)?.country || "US";
}
