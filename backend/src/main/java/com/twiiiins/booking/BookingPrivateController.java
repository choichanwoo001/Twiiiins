package com.twiiiins.booking;

import com.twiiiins.dto.ApiResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/booking")
@RequiredArgsConstructor
public class BookingPrivateController {

    private final BookingPrivateService service;

    @GetMapping("/wishes")
    public ApiResponse<?> listWishes() { return ApiResponse.success(service.listWishes()); }

    @PostMapping("/wishes")
    public ApiResponse<?> createWish(@Valid @RequestBody BookingPrivateService.WishRequest req, Authentication auth) {
        return ApiResponse.created(service.createWish(req, auth));
    }

    @PutMapping("/wishes/{id}")
    public ApiResponse<?> updateWish(@PathVariable Long id, @Valid @RequestBody BookingPrivateService.WishRequest req, Authentication auth) {
        return ApiResponse.success(service.updateWish(id, req, auth));
    }

    @DeleteMapping("/wishes/{id}")
    public ApiResponse<?> deleteWish(@PathVariable Long id, @RequestParam(required = false) Long version, Authentication auth) {
        service.deleteWish(id, version, auth);
        return ApiResponse.success("Deleted");
    }

    @GetMapping("/leads")
    public ApiResponse<?> listLeads() { return ApiResponse.success(service.listLeads()); }

    @PostMapping("/leads")
    public ApiResponse<?> createLead(@Valid @RequestBody BookingPrivateService.LeadRequest req, Authentication auth) {
        return ApiResponse.created(service.createLead(req, auth));
    }

    @PutMapping("/leads/{id}")
    public ApiResponse<?> updateLead(@PathVariable Long id, @Valid @RequestBody BookingPrivateService.LeadRequest req, Authentication auth) {
        return ApiResponse.success(service.updateLead(id, req, auth));
    }

    @DeleteMapping("/leads/{id}")
    public ApiResponse<?> deleteLead(@PathVariable Long id, @RequestParam(required = false) Long version, Authentication auth) {
        service.deleteLead(id, version, auth);
        return ApiResponse.success("Deleted");
    }

    @GetMapping("/venues")
    public ApiResponse<?> listVenues() { return ApiResponse.success(service.listVenues()); }

    @PostMapping("/venues")
    public ApiResponse<?> createVenue(@Valid @RequestBody BookingPrivateService.VenueRequest req, Authentication auth) {
        return ApiResponse.created(service.createVenue(req, auth));
    }

    @PutMapping("/venues/{id}")
    public ApiResponse<?> updateVenue(@PathVariable Long id, @Valid @RequestBody BookingPrivateService.VenueRequest req, Authentication auth) {
        return ApiResponse.success(service.updateVenue(id, req, auth));
    }

    @DeleteMapping("/venues/{id}")
    public ApiResponse<?> deleteVenue(@PathVariable Long id, @RequestParam(required = false) Long version, Authentication auth) {
        service.deleteVenue(id, version, auth);
        return ApiResponse.success("Deleted");
    }

    @GetMapping("/contacts")
    public ApiResponse<?> listContacts() { return ApiResponse.success(service.listContacts()); }

    @PostMapping("/contacts")
    public ApiResponse<?> createContact(@Valid @RequestBody BookingPrivateService.ContactRequest req, Authentication auth) {
        return ApiResponse.created(service.createContact(req, auth));
    }

    @PutMapping("/contacts/{id}")
    public ApiResponse<?> updateContact(@PathVariable Long id, @Valid @RequestBody BookingPrivateService.ContactRequest req, Authentication auth) {
        return ApiResponse.success(service.updateContact(id, req, auth));
    }

    @DeleteMapping("/contacts/{id}")
    public ApiResponse<?> deleteContact(@PathVariable Long id, @RequestParam(required = false) Long version, Authentication auth) {
        service.deleteContact(id, version, auth);
        return ApiResponse.success("Deleted");
    }
}
