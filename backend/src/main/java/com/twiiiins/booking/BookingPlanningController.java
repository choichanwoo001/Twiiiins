package com.twiiiins.booking;

import com.twiiiins.dto.ApiResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/booking")
@RequiredArgsConstructor
public class BookingPlanningController {

    private final BookingPlanningService service;

    @ExceptionHandler(BookingPlanningService.OverlapException.class)
    @ResponseStatus(org.springframework.http.HttpStatus.CONFLICT)
    public ApiResponse<?> overlap(BookingPlanningService.OverlapException ex) {
        var response = ApiResponse.error("CONCERT_OVERLAP", "Overlapping confirmed concerts");
        response.setData(ex.shows);
        return response;
    }

    @GetMapping("/concerts")
    public ApiResponse<?> listConcerts() {
        return ApiResponse.success(service.listConcerts());
    }

    @PostMapping("/concerts")
    public ApiResponse<?> createConcert(@Valid @RequestBody BookingPlanningService.ConcertRequest req, Authentication auth) {
        return ApiResponse.created(service.createConcert(req, auth));
    }

    @PutMapping("/concerts/{id}")
    public ApiResponse<?> updateConcert(@PathVariable Long id, @Valid @RequestBody BookingPlanningService.ConcertRequest req, Authentication auth) {
        return ApiResponse.success(service.updateConcert(id, req, auth));
    }

    @DeleteMapping("/concerts/{id}")
    public ApiResponse<?> deleteConcert(@PathVariable Long id, @RequestParam(required = false) Long version, Authentication auth) {
        service.deleteConcert(id, version, auth);
        return ApiResponse.success("Deleted");
    }

    @GetMapping("/windows")
    public ApiResponse<?> listWindows() {
        return ApiResponse.success(service.listWindows());
    }

    @PostMapping("/windows")
    public ApiResponse<?> createWindow(@Valid @RequestBody BookingPlanningService.WindowRequest req, Authentication auth) {
        return ApiResponse.created(service.createWindow(req, auth));
    }

    @PutMapping("/windows/{id}")
    public ApiResponse<?> updateWindow(@PathVariable Long id, @Valid @RequestBody BookingPlanningService.WindowRequest req, Authentication auth) {
        return ApiResponse.success(service.updateWindow(id, req, auth));
    }

    @DeleteMapping("/windows/{id}")
    public ApiResponse<?> deleteWindow(@PathVariable Long id, @RequestParam(required = false) Long version, Authentication auth) {
        service.deleteWindow(id, version, auth);
        return ApiResponse.success("Deleted");
    }
}
