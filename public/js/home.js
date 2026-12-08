// elements from html
const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");
const brandList = document.getElementById("brand-list");
const filters = document.getElementById("filters");
const categoryBoxes = document.querySelectorAll('input[name="category"]');
const maxPriceInput = document.getElementById("max-price");
const maxPriceValue = document.getElementById("max-price-value");
const resultsText = document.getElementById("resultsText");
const productGrid = document.getElementById("product-grid");
const noResultsText = document.getElementById("noResultsText");
const errorText = document.getElementById("errorText");


// Asks the server for products and gives back json could be saved into list
async function fetchProducts(url) {
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error("Request failed: " + response.status);
    }

    return await response.json();
}

//parameter builder
function buildProductsUrl() {
    const params = new URLSearchParams();

    const text = searchInput.value.trim();
    if (text !== "") {
        params.append("q", text);
    }

    for (const box of categoryBoxes) {
        if (box.checked) {
            params.append("category", box.value);
        }
    }

    // the slider always has a value; only send it when it's below the top ($500 = no limit)
    if (maxPriceInput.value !== maxPriceInput.max) {
        params.append("maxPrice", maxPriceInput.value);
    }

    // the sort radio button that is picked
    const sortRadio = document.querySelector('input[name="sort"]:checked');
    params.append("sort", sortRadio.value);

    return "/api/products?" + params.toString();
}


// Small helper: makes an element with an optional class and text
// e.g. makeElement("p", "brand", "Samsung") → <p class="brand">Samsung</p>
function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className !== "") {
        element.classList.add(className);
    }
    if (text !== "") {
        element.textContent = text;
    }
    return element;
}


// Builds the "Details" part of one card (same structure as the SAMPLE cards)
function makeDetails(product) {
    const details = makeElement("section", "details", "");
    details.hidden = true;                                 // real cards start closed

    details.appendChild(makeElement("h4", "", "About this product"));

    // bigger picture with a caption
    const figure = document.createElement("figure");
    const bigImg = document.createElement("img");
    bigImg.src = "media/products/" + product.image;
    bigImg.alt = product.brand + " " + product.name;
    bigImg.width = 400;
    bigImg.height = 400;
    figure.appendChild(bigImg);
    figure.appendChild(makeElement("figcaption", "", product.brand + " " + product.name));
    details.appendChild(figure);

    // <p><strong>Brand:</strong> <span>…</span><br><em>Category:</em> <span>…</span></p>
    const info = document.createElement("p");
    info.appendChild(makeElement("strong", "", "Brand:"));
    info.append(" ");
    info.appendChild(makeElement("span", "detail-brand", product.brand));
    info.appendChild(document.createElement("br"));
    info.appendChild(makeElement("em", "", "Category:"));
    info.append(" ");
    info.appendChild(makeElement("span", "detail-category", product.category));
    details.appendChild(info);

    details.appendChild(makeElement("p", "description", product.description));

    // link to the brand's site (only if it really is an https:// link)
    details.appendChild(makeElement("h5", "", "Official site"));
    if (product.brand_url.startsWith("https://")) {
        const link = makeElement("a", "brand-link", "Visit " + product.brand);
        link.href = product.brand_url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        details.appendChild(link);
    }

    details.appendChild(makeElement("h6", "small-print", "Prices are made up for this demo."));

    return details;
}


// Draws one card per product (same structure as the SAMPLE cards in index.html)
function displayProducts(list) {

    productGrid.replaceChildren();

    for (let i = 0; i < list.length; i++) {
        const product = list[i];
        const card = makeElement("article", "card", "");

        const img = document.createElement("img");
        img.src = "media/products/" + product.image;
        img.alt = product.brand + " " + product.name;
        img.width = 200;
        img.height = 200;
        card.appendChild(img);

        card.appendChild(makeElement("h3", "name", product.name));
        card.appendChild(makeElement("p", "brand", product.brand));
        card.appendChild(makeElement("p", "price", "$" + product.price));

        // Details button + the details part (closed at first)
        const toggle = makeElement("button", "details-toggle", "Details");
        toggle.type = "button";
        toggle.setAttribute("aria-expanded", "false");
        card.appendChild(toggle);
        card.appendChild(makeDetails(product));

        const cartButton = makeElement("button", "add-to-cart", "Add to Cart");
        cartButton.type = "button";
        // shortcut: hidden for everyone, show it to logged-in Customers once /api/me and the Cart exist
        cartButton.hidden = true;
        card.appendChild(cartButton);

        productGrid.appendChild(card);
    }

    if (list.length === 0) {
        noResultsText.textContent = "No products found.";
    } else {
        noResultsText.textContent = "";
    }
}


// Asks the server for the products and displays them on the page
async function loadProducts() {

    if (!searchForm.reportValidity()) {
        return;
    }

    errorText.textContent = "";

    const text = searchInput.value.trim();
    if (text === "") {
        resultsText.textContent = "";
    } else {
        resultsText.textContent = "Results for: " + text;
    }

    try {
        const list = await fetchProducts(buildProductsUrl());
        displayProducts(list);
    } catch (error) {
        productGrid.replaceChildren();
        noResultsText.textContent = "";
        errorText.textContent = "Couldn't load products. Please try again.";
    }
}

// Fills the search suggestions with every brand and product name
async function loadSuggestions() {
    try {
        const list = await fetchProducts("/api/products?sort=price_asc");

        const words = new Set();          // a Set ignores duplicates
        for (const product of list) {
            words.add(product.brand);     // e.g. "Samsung"
            words.add(product.name);      // e.g. "Galaxy A15"
        }

        for (const word of words) {
            const option = document.createElement("option");
            option.value = word;          // <option value="Samsung">
            brandList.appendChild(option);
        }

        // A random brand as a hint in the empty search box (nothing secret depends on Math.random)
        if (list.length > 0) {
            let pick = list[Math.floor(Math.random() * list.length)];
            searchInput.placeholder = "Try: " + pick.brand;
        }
    } catch (error) {
        // if it fails there are just no suggestions and search still works
    }
}


// the code runs from here

// Search button (or Enter in the search box)
searchForm.addEventListener("submit", function (event) {
    event.preventDefault();
    loadProducts();
});

// Details buttons: open or close that card's details
// (one listener on the grid works for every card, even ones drawn later)
productGrid.addEventListener("click", function (event) {
    const toggle = event.target.closest(".details-toggle");
    if (toggle === null) {
        return;                                   // the click wasn't on a Details button
    }

    const details = toggle.nextElementSibling;    // the <section class="details"> right after it
    const isOpen = toggle.getAttribute("aria-expanded") === "true";

    details.hidden = isOpen;                      // open → hide it, closed → show it
    toggle.setAttribute("aria-expanded", String(!isOpen));
});

// Moving the slider updates the "$500" text next to it
maxPriceInput.addEventListener("input", function () {
    maxPriceValue.textContent = "$" + maxPriceInput.value;
});

// Any checkbox, the slider or a sort option changes → load right away
filters.addEventListener("change", () => loadProducts());

// The menu's Categories links open index.html?category=Phones, so start from the address
const urlParams = new URLSearchParams(window.location.search);
searchInput.value = urlParams.get("q") ?? "";
for (const box of categoryBoxes) {
    box.checked = urlParams.getAll("category").includes(box.value);
}

loadProducts();
loadSuggestions();
