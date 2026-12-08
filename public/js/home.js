// elements from html
const searchForm = document.getElementById("searchForm");
const searchInput = document.getElementById("searchInput");
const resultsText = document.getElementById("resultsText");
const productGrid = document.getElementById("productGrid");
const noResultsText = document.getElementById("noResultsText");
const errorText = document.getElementById("errorText");
const categoryBoxes = document.querySelectorAll('input[name="category"]');
const maxPriceInput = document.getElementById("maxPrice");
const sortSelect = document.getElementById("sortSelect");
const brandList = document.getElementById("brandList");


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

    if (maxPriceInput.value !== "") {
        params.append("maxPrice", maxPriceInput.value);
    }

    params.append("sort", sortSelect.value);

    return "/api/products?" + params.toString();
}


// Draws one card per product
function displayProducts(list) {

    productGrid.replaceChildren();

    for (const product of list) {
        const card = document.createElement("article"); // <article></article>
        card.classList.add("product-card");  //<article class="product-card"></article>

        const img = document.createElement("img");  //<article class="product-card"> <img> </article>
        img.src = "media/products/" + product.image;
        img.alt = product.name;

        const name = document.createElement("h3");
        name.textContent = product.name;

        const brand = document.createElement("p");
        brand.textContent = product.brand;

        const price = document.createElement("p");
        price.textContent = "$" + product.price;

        card.appendChild(img);
        card.appendChild(name);
        card.appendChild(brand);
        card.appendChild(price);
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
    } catch (error) {
        // if it fails there are just no suggestions and search still works
    }
}








// the code runs from here

searchForm.addEventListener("submit", function (event) {
    event.preventDefault();
    loadProducts();
});


loadProducts();

loadSuggestions();